import { html, raw, icon, markdown } from '../lib/html.js';
import { isAdmin } from '../lib/auth.js';

export const baseUrl = (req) =>
  process.env.APP_URL?.replace(/\/$/, '') ||
  (process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : `${req.protocol}://${req.get('host')}`);

export const brand = () => html`<a class="brand" href="/" aria-label="Shark Nexus home">
  <img src="/img/shark.webp" alt="" width="52" height="32"><span>SHARK <b>NEXUS</b></span></a>`;

export const csrfField = (res) => html`<input type="hidden" name="_csrf" value="${res.locals.csrf}">`;

// Only ever render an external link we built or validated as https, never arbitrary text.
export const safeUrl = (u) => (typeof u === 'string' && /^https:\/\/[^\s"'<>]+$/.test(u) ? u : '');

const NAV = [['/features', 'Features'], ['/communities', 'Communities'], ['/download', 'Download'], ['/help', 'Help'], ['/about', 'About']];

function header(req, res) {
  const cur = (href) => (req.path === href || req.path.startsWith(`${href}/`) ? raw('aria-current="page"') : '');
  const site = res.locals.site || {};
  const discord = safeUrl(site.discord_url);
  const nav = site.services_enabled === '1' ? [...NAV.slice(0, 2), ['/services', 'Services'], ...NAV.slice(2)] : NAV;
  return html`<header class="site-header"><div class="wrap bar">
    ${brand()}
    <button class="nav-toggle" type="button" aria-expanded="false" aria-controls="nav" aria-label="Open menu">${icon('menu')}</button>
    <nav id="nav" aria-label="Main">
      <ul>${nav.map(([h, l]) => html`<li><a href="${h}" ${cur(h)}>${l}</a></li>`)}</ul>
      <div class="nav-actions">
        ${discord ? html`<a class="btn ghost sm" href="${discord}" target="_blank" rel="noopener noreferrer">${icon('message-circle')} Discord</a>` : ''}
        ${req.user
          ? html`${isAdmin(req.user) ? html`<a class="btn ghost sm" href="/admin">${icon('shield')} Admin</a>` : ''}
             <a class="btn sm" href="/dashboard">${icon('layout-dashboard')} Dashboard</a>
             <form method="post" action="/logout">${csrfField(res)}<button class="btn ghost sm">Sign out</button></form>`
          : html`<a class="btn ghost sm" href="/login">Log in</a><a class="btn sm" href="/register">Create account</a>`}
      </div>
    </nav>
  </div></header>`;
}

const footer = (res) => { const discord = safeUrl(res?.locals?.site?.discord_url); return html`<footer class="site-footer"><div class="wrap">
  <div class="foot-grid">
    <div>${brand()}<p class="muted">The next-generation gaming communication and community platform by Shark Gaming Technologies.</p>${discord ? html`<a class="btn ghost sm" href="${discord}" target="_blank" rel="noopener noreferrer">${icon('message-circle')} Join our Discord</a>` : ''}</div>
    <nav aria-label="Product"><h2>Product</h2><a href="/features">Features</a><a href="/download">Download</a><a href="/communities">Communities</a></nav>
    <nav aria-label="Company"><h2>Company</h2><a href="/about">About us</a><a href="/contact">Contact</a><a href="/contact?type=partnerships">Partnerships</a></nav>
    <nav aria-label="Support"><h2>Support</h2><a href="/help">Help Centre</a><a href="/account/tickets">Support tickets</a><a href="/account/settings">Account settings</a></nav>
    <nav aria-label="Legal"><h2>Legal</h2><a href="/privacy">Privacy Policy</a><a href="/terms">Terms of Service</a></nav>
  </div>
  <p class="copyright">© ${new Date().getFullYear()} Shark Gaming Technologies. All rights reserved.</p>
</div></footer>`; };

export function page(req, res, { title, description, body, noindex, status = 200, side }) {
  const url = baseUrl(req) + req.path;
  const full = title ? `${title} · Shark Nexus` : 'Shark Nexus · Your community. Your connection. Your nexus.';
  const desc = description || 'Shark Nexus is a gaming communication and community platform for messaging, voice, video and communities.';
  const flash = res.locals.flash;
  const doc = html`<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${full}</title>
<meta name="description" content="${desc}">
${noindex ? raw('<meta name="robots" content="noindex">') : html`<link rel="canonical" href="${url}">`}
<meta name="theme-color" content="#07070d">
<meta property="og:type" content="website"><meta property="og:site_name" content="Shark Nexus">
<meta property="og:title" content="${full}"><meta property="og:description" content="${desc}">
<meta property="og:url" content="${url}"><meta property="og:image" content="${baseUrl(req)}/img/og.jpg">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" type="image/png" sizes="32x32" href="/img/icon-32.png">
<link rel="icon" type="image/png" sizes="192x192" href="/img/icon-192.png">
<link rel="apple-touch-icon" href="/img/icon-180.png">
<link rel="manifest" href="/site.webmanifest">
<link rel="stylesheet" href="/css/site.css">
<script src="/js/site.js" defer></script>
</head>
<body data-accent="${req.user?.accent || 'violet'}">
<a class="skip" href="#main">Skip to content</a>
<div class="ambient" aria-hidden="true"></div>
<div class="rgb-line" aria-hidden="true"></div>
${header(req, res)}
${res.locals.announcement ? html`<div class="announce" role="status">${icon('megaphone')} <strong>${res.locals.announcement.title}</strong> <span>${res.locals.announcement.body}</span></div>` : ''}
${flash ? html`<div class="wrap"><div class="flash ${flash.type}" role="${flash.type === 'error' ? 'alert' : 'status'}">${icon(flash.type === 'error' ? 'circle-alert' : 'circle-check')} <span>${flash.text}</span></div></div>` : ''}
<main id="main">${side ? html`<div class="wrap shell">${side}<div class="shell-main">${body}</div></div>` : body}</main>
${footer(res)}
</body></html>`;
  res.status(status).type('html').send(doc.toString());
}

export const pageHead = (eyebrow, title, lead) => html`<section class="page-head"><div class="wrap">
  <p class="eyebrow">${eyebrow}</p><h1>${title}</h1>${lead ? html`<p class="lead">${lead}</p>` : ''}</div></section>`;

export const prose = (text) => html`<div class="prose">${markdown(text)}</div>`;

export const badge = (value) => html`<span class="badge b-${String(value).replace(/\W/g, '-')}">${String(value).replace(/_/g, ' ')}</span>`;

export const table = (heads, rows, empty = 'Nothing here yet.') =>
  rows.length
    ? html`<div class="table-wrap"><table><thead><tr>${heads.map((h) => html`<th scope="col">${h}</th>`)}</tr></thead>
        <tbody>${rows.map((r) => html`<tr>${r.map((c, i) => html`<td data-label="${heads[i]}">${c}</td>`)}</tr>`)}</tbody></table></div>`
    : html`<p class="empty">${icon('inbox')} ${empty}</p>`;

export const field = (label, name, { type = 'text', value = '', required, autocomplete, hint, rows, max, min, placeholder, options } = {}) => {
  const id = `f-${name}`;
  const attrs = raw([required && 'required', max && `maxlength="${Number(max)}"`, min && `minlength="${Number(min)}"`].filter(Boolean).join(' '));
  return html`<div class="field"><label for="${id}">${label}</label>
    ${options
      ? html`<select id="${id}" name="${name}" ${attrs}>${options.map(([v, l]) => html`<option value="${v}" ${String(v) === String(value) ? raw('selected') : ''}>${l}</option>`)}</select>`
      : rows
        ? html`<textarea id="${id}" name="${name}" rows="${rows}" ${attrs} placeholder="${placeholder || ''}">${value}</textarea>`
        : html`<input id="${id}" name="${name}" type="${type}" value="${value}" ${attrs} autocomplete="${autocomplete || 'off'}" placeholder="${placeholder || ''}">`}
    ${hint ? html`<small class="muted">${hint}</small>` : ''}</div>`;
};
