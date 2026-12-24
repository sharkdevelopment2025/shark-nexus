import express from 'express';
import compression from 'compression';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { migrate, one, q, databaseProblem } from './db.js';
import { html, icon } from './lib/html.js';
import { page } from './views/layout.js';
import { loadUser, parseCookies, setCookie, token, safeEqual } from './lib/auth.js';
import { router as publicRoutes } from './routes/public.js';
import { router as accountRoutes } from './routes/account.js';
import { router as adminRoutes } from './routes/admin.js';
import { router as billingRoutes, webhook } from './routes/billing.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(compression());

app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self' https://checkout.stripe.com https://billing.stripe.com; frame-ancestors 'self' https://railway.com https://*.railway.com",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  if (req.secure) res.set('Strict-Transport-Security', 'max-age=31536000');
  next();
});

const assets = { maxAge: process.env.NODE_ENV === 'production' ? '1h' : 0 };
app.use(express.static(path.join(root, 'public'), assets));

// A Vercel copy with no database of its own forwards visitors to the main site instead of showing an error.
if (process.env.VERCEL && !process.env.DATABASE_URL && !process.env.POSTGRES_URL) {
  app.use((req, res) => res.redirect(307, `https://shark-nexus-production.up.railway.app${req.originalUrl}`));
}

// Create tables on first use (serverless functions have no start-up step). A failure is retried on the next request.
let ready;
const ensureDatabase = () => (ready ||= migrate().catch((e) => { ready = undefined; throw e; }));
app.use((req, res, next) => ensureDatabase().then(() => next(), (e) => {
  console.error('database unavailable:', e.message);
  res.status(503).type('text').send(`Shark Nexus is temporarily unavailable. ${databaseProblem(e)}`);
}));

// Stripe needs the raw body, so it is mounted before any body parsing or CSRF checks
app.use(webhook);
app.use(express.urlencoded({ extended: false, limit: '200kb' }));

app.use(async (req, res, next) => {
  const cookies = parseCookies(req);
  let csrf = cookies.sn_csrf;
  if (!csrf || !/^[\w-]{20,60}$/.test(csrf)) {
    csrf = token(24);
    setCookie(req, res, 'sn_csrf', csrf, 60 * 60 * 24 * 30);
  }
  res.locals.csrf = csrf;
  res.flash = (type, text) => setCookie(req, res, 'sn_flash', Buffer.from(JSON.stringify({ type, text })).toString('base64url'), 60);
  if (req.method === 'GET' && cookies.sn_flash) {
    try {
      const f = JSON.parse(Buffer.from(cookies.sn_flash, 'base64url').toString());
      res.locals.flash = { type: f.type === 'error' ? 'error' : 'success', text: String(f.text).slice(0, 300) };
    } catch { /* ignore a malformed cookie */ }
    setCookie(req, res, 'sn_flash', '', 0);
  }
  res.set('Cache-Control', 'private, no-store');
  req.user = await loadUser(req);
  if (req.method === 'GET') res.locals.announcement = await one('SELECT title, body FROM announcements WHERE published ORDER BY created_at DESC LIMIT 1');

  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.get('origin');
    let sameOrigin = true;
    if (origin && origin !== 'null') {
      try { sameOrigin = new URL(origin).host === req.get('host'); } catch { sameOrigin = false; }
    }
    // multipart uploads are token-checked while they are parsed
    const multipart = req.is('multipart/form-data') && req.path === '/admin/installers/upload';
    if (!sameOrigin || (!multipart && !safeEqual(req.body?._csrf || '', cookies.sn_csrf || token()))) {
      return next(Object.assign(new Error('Your form expired. Go back, reload the page and try again.'), { status: 403 }));
    }
    req.body ||= {};
  }
  next();
});

app.use(publicRoutes, accountRoutes, billingRoutes, adminRoutes);

const errorPage = (req, res, status, title, message) => {
  res.locals.csrf ||= '';
  page(req, res, {
    title, status, noindex: true,
    body: html`<div class="wrap auth"><div class="card glow"><img src="/img/icon-192.png" alt="" width="88" height="88"><p class="eyebrow">Error ${status}</p><h1>${title}</h1><p class="muted">${message}</p>
      <div class="actions"><a class="btn" href="/">${icon('house')} Back home</a><a class="btn ghost" href="/help">Help Centre</a></div></div></div>`,
  });
};
app.use((req, res) => errorPage(req, res, 404, 'Page not found', 'That page has drifted out of range.'));
app.use((err, req, res, _next) => {
  const status = err.status || err.statusCode || 500;
  if (status >= 500) console.error(err);
  if (res.headersSent) return res.destroy();
  errorPage(req, res, status, status === 403 ? 'Access denied' : status === 429 ? 'Slow down' : 'Something went wrong', status < 500 ? err.message : 'We hit a problem on our side. Please try again shortly.');
});

export default app;

// On Vercel the app is called per request (api/index.js); everywhere else it runs as a normal server.
export let server;
if (!process.env.VERCEL) {
  await ensureDatabase();
  const port = Number(process.env.PORT || 8080);
  server = app.listen(port, '0.0.0.0', () => console.log(`Shark Nexus listening on ${port}`));
  process.on('SIGTERM', () => server.close(() => process.exit(0)));
}

// expired rows are already ignored by every query; this only tidies them away
const sweep = () => q('DELETE FROM sessions WHERE expires_at < now()').then(() => q('DELETE FROM password_resets WHERE expires_at < now()')).catch((e) => console.error(e.message));
setInterval(sweep, 6 * 3_600_000).unref();
