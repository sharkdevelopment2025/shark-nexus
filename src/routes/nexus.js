// "Log in with Shark Nexus": people use their app account on this website, or link it to the account they already have here.
import { Router } from 'express';
import { q, one, pool } from '../db.js';
import { html, icon, date } from '../lib/html.js';
import { page, csrfField } from '../views/layout.js';
import { hashPassword, startSession, requireUser, rateLimit, token, safeEqual, setCookie, parseCookies } from '../lib/auth.js';
import { APP_URL, appApi, callbackUrl, challengeFor, freshLink, linkOf, nexusReady, saveLink } from '../lib/nexus.js';
import { accountNav, safeNext } from './account.js';

export const router = Router();
const HOME = '/account/connections';

// Started with a link rather than a form: the page's form-action rule would block a form from leaving the site.
router.get('/auth/nexus', rateLimit('nexus', 30, 600_000), async (req, res) => {
  if (!(await nexusReady(req))) {
    res.flash('error', 'Shark Nexus login is not available right now. Please try again shortly.');
    return res.redirect(303, req.user ? HOME : '/login');
  }
  const state = token();
  const verifier = token(48);
  // remembers which website account (if any) asked, so an answer can never attach to a different one
  const saved = Buffer.from(JSON.stringify({ state, verifier, user: req.user?.id ?? null, next: safeNext(req.query.next) })).toString('base64url');
  setCookie(req, res, 'sn_nexus', saved, 900);
  res.redirect(303, `${APP_URL}/app/?${new URLSearchParams({ connect: '1', redirect: callbackUrl(req), state, challenge: challengeFor(verifier) })}`);
});

async function createFromApp(u, link) {
  const base = String(u.username).replace(/[^a-zA-Z0-9_]/g, '_').slice(0, 24).padEnd(3, '_');
  const hash = await hashPassword(token());
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    let username = base;
    while ((await client.query('SELECT 1 FROM profiles WHERE lower(username)=lower($1)', [username])).rowCount) username = `${base.slice(0, 18)}_${token(6).replace(/\W/g, '').slice(0, 5)}`;
    const { rows } = await client.query('INSERT INTO users (email, password_hash, password_set) VALUES ($1,$2,false) RETURNING id', [String(u.email).trim().toLowerCase(), hash]);
    await client.query('INSERT INTO profiles (user_id, username, display_name) VALUES ($1,$2,$3)', [rows[0].id, username, String(u.displayName).slice(0, 40) || username]);
    await saveLink(client, rows[0].id, u, link);
    await client.query('COMMIT');
    return rows[0].id;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

router.get('/auth/nexus/callback', rateLimit('nexus-back', 30, 600_000), async (req, res) => {
  let saved;
  try { saved = JSON.parse(Buffer.from(parseCookies(req).sn_nexus || '', 'base64url').toString()); } catch { /* handled below */ }
  setCookie(req, res, 'sn_nexus', '', 0);
  const linking = !!saved?.user;
  const stop = (message, to = linking ? HOME : '/login') => { res.flash('error', message); res.redirect(303, to); };
  if (!saved?.state || typeof req.query.state !== 'string' || !safeEqual(req.query.state, saved.state)) return stop('That login took too long. Please try again.', req.user ? HOME : '/login');
  if ((req.user?.id ?? null) !== saved.user) return stop('Your website login changed part-way through. Please try again.', req.user ? HOME : '/login');
  if (typeof req.query.code !== 'string') return stop('Shark Nexus login was cancelled.');

  let u; let link;
  try { ({ user: u, token: link } = await appApi('POST', '/connect/token', { body: { code: req.query.code, verifier: saved.verifier, redirect: callbackUrl(req) } })); }
  catch (e) {
    if (!e.app || e.status >= 500) console.error('nexus login:', e.message);
    return stop(e.status === 403 ? e.message : 'Shark Nexus could not confirm that login. Please try again.');
  }
  const owner = await one('SELECT l.user_id, u.status FROM nexus_links l JOIN users u ON u.id=l.user_id WHERE l.nexus_id=$1', [u.id]);

  if (linking) {
    if (owner && owner.user_id !== saved.user) return stop('That Shark Nexus account is already linked to a different website account.');
    await saveLink(pool, saved.user, u, link);
    res.flash('success', `Linked to @${u.username} on Shark Nexus.`);
    return res.redirect(303, HOME);
  }
  if (owner) {
    if (owner.status !== 'active') return stop('This account is suspended. Contact support for help.');
    await saveLink(pool, owner.user_id, u, link);
    await startSession(req, res, owner.user_id);
    return res.redirect(303, safeNext(saved.next));
  }
  // Never join accounts just because the emails match: the owner proves it by logging in here first.
  const taken = () => stop('You already have a website account with that email. Log in below, then press Link Shark Nexus.', `/login?next=${encodeURIComponent(HOME)}`);
  if (await one('SELECT 1 FROM users WHERE email=$1', [String(u.email).trim().toLowerCase()])) return taken();
  let id;
  try { id = await createFromApp(u, link); }
  catch (e) { if (e.code !== '23505') throw e; return taken(); }
  await startSession(req, res, id);
  res.flash('success', 'Your website account is ready, using your Shark Nexus login.');
  res.redirect(303, safeNext(saved.next));
});

export const nexusCard = (link) => {
  const pro = link.pro_until && new Date(link.pro_until) > new Date();
  return html`<div class="nexus-link">${link.avatar ? html`<img src="${link.avatar}" alt="" width="56" height="56">` : html`<span class="av" style="--h:190">${link.display_name[0]?.toUpperCase()}</span>`}
    <div><b>${link.display_name}</b> <span class="muted">@${link.username}</span>
    <div class="nexus-badges">${pro ? html`<span class="badge b-active">${new Date(link.pro_until).getFullYear() > 2100 ? 'Pro' : `Pro until ${date(link.pro_until)}`}</span>` : ''}${link.badges.map((b) => html`<span class="badge" style="color:${b.colour};border-color:${b.colour}">${b.name}</span>`)}</div></div></div>`;
};

router.get(HOME, requireUser, async (req, res) => {
  const [link, account, ready] = await Promise.all([freshLink(req.user.id), one('SELECT password_set FROM users WHERE id=$1', [req.user.id]), nexusReady(req)]);
  const start = (label) => (ready ? html`<a class="btn" href="/auth/nexus">${icon('link')} ${label}</a>` : html`<p class="notice">${icon('info')} <span>Shark Nexus login is not available right now.</span></p>`);
  page(req, res, {
    title: 'Connections', noindex: true, side: accountNav(req),
    body: html`<h1>Connections</h1><div class="card"><h2>Shark Nexus app</h2>
      ${!link ? html`<p class="muted">Link your app account to log in here with one click and show your app picture, badges, Pro and boosts.</p>${start('Link Shark Nexus')}`
        : html`${nexusCard(link)}
          ${link.token ? '' : html`<p class="notice">${icon('info')} <span>This link was turned off in the app. Reconnect to see your picture, badges and Pro again.</span></p>`}
          <div class="actions left">${link.token ? html`<a class="btn ghost" href="${APP_URL}/app/">${icon('external-link')} Open Shark Nexus</a>` : start('Reconnect')}
          ${account.password_set ? html`<form method="post" action="/account/connections/unlink" data-confirm="Unlink your Shark Nexus app account?">${csrfField(res)}<button class="btn danger">Unlink</button></form>`
            : html`<a class="btn ghost" href="/account/security">Set a website password to unlink</a>`}</div>`}</div>`,
  });
});

router.post('/account/connections/unlink', requireUser, rateLimit('unlink', 10, 600_000), async (req, res) => {
  const [link, account] = await Promise.all([linkOf(req.user.id), one('SELECT password_set FROM users WHERE id=$1', [req.user.id])]);
  if (!account.password_set) res.flash('error', 'Set a website password first, or you would be locked out.');
  else if (link) {
    if (link.token) await appApi('DELETE', '/connect/me', { link: link.token }).catch((e) => console.error('nexus unlink:', e.message));
    await q('DELETE FROM nexus_links WHERE user_id=$1', [req.user.id]);
    res.flash('success', 'Shark Nexus app account unlinked.');
  }
  res.redirect(303, HOME);
});
