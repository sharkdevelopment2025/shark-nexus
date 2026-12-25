import { Router } from 'express';
import { q, one, pool } from '../db.js';
import { html, icon, date, dateTime } from '../lib/html.js';
import { page, field, csrfField, badge, table } from '../views/layout.js';
import { hashPassword, verifyPassword, DUMMY_HASH, passwordProblem, startSession, requireUser, rateLimit, token, sha256, safeEqual, setCookie, PERMISSIONS, audit } from '../lib/auth.js';
import { latestDownload, DOWNLOAD_URL } from './public.js';
import { activeVoucher, redeemCode } from '../lib/codes.js';
import { APP_URL, appPlan, freshLink, nexusReady } from '../lib/nexus.js';

export const router = Router();

export const safeNext = (n) => (typeof n === 'string' && /^\/(?![/\\])[\w\-./?=&%]*$/.test(n) ? n : '/dashboard');
const USERNAME = /^[a-zA-Z0-9_]{3,24}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const authPage = (req, res, { title, lead, form, foot, status }) => page(req, res, {
  title, noindex: true, status,
  body: html`<div class="wrap auth"><div class="card glow">
    <img src="/img/icon-192.png" alt="Shark Nexus" width="88" height="88">
    <h1>${title}</h1><p class="muted">${lead}</p>${form}<p class="muted foot">${foot}</p></div></div>`,
});

// "Log in with Shark Nexus", shown only when the app server is ready for it
const nexusButton = async (req, verb) => (await nexusReady(req)) ? html`<div class="or"><span>or</span></div>
  <a class="btn ghost block" href="/auth/nexus?next=${encodeURIComponent(req.query.next || '')}">${icon('gamepad-2')} ${verb} with Shark Nexus</a>
  <p class="muted small">Uses your Shark Nexus app account. If you are new to the website, continuing means you are 13 or over and accept the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p>` : '';

router.get('/login', async (req, res) => {
  if (req.user) return res.redirect(303, '/dashboard');
  authPage(req, res, {
    title: 'Log in', lead: 'Welcome back to your Nexus.',
    form: html`<form method="post" action="/login">${csrfField(res)}<input type="hidden" name="next" value="${req.query.next || ''}">
      ${field('Email', 'email', { type: 'email', required: true, autocomplete: 'email' })}
      ${field('Password', 'password', { type: 'password', required: true, autocomplete: 'current-password' })}
      <button class="btn block">Log in</button></form>${await nexusButton(req, 'Log in')}`,
    foot: html`New here? <a href="/register">Create an account</a><br>Forgotten your password? <a href="/contact?type=technical">Ask support for a reset link</a>`,
  });
});

router.post('/login', rateLimit('login', 10, 600_000), async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const user = await one('SELECT id, password_hash, status FROM users WHERE email=$1', [email]);
  const ok = await verifyPassword(String(req.body.password || '').slice(0, 200), user?.password_hash || DUMMY_HASH);
  if (!user || !ok || user.status !== 'active') {
    res.flash('error', user && ok ? 'This account is suspended. Contact support for help.' : 'Email or password is incorrect.');
    return res.redirect(303, `/login?next=${encodeURIComponent(safeNext(req.body.next))}`);
  }
  await startSession(req, res, user.id);
  res.redirect(303, safeNext(req.body.next));
});

const registerForm = (res, v = {}) => html`
  ${field('Username', 'username', { required: true, max: 24, min: 3, value: v.username, autocomplete: 'username', hint: '3–24 letters, numbers or underscores' })}
  ${field('Email', 'email', { type: 'email', required: true, value: v.email, autocomplete: 'email' })}
  ${field('Password', 'password', { type: 'password', required: true, min: 10, autocomplete: 'new-password', hint: 'At least 10 characters' })}`;

router.get('/register', async (req, res) => {
  if (req.user) return res.redirect(303, '/dashboard');
  authPage(req, res, {
    title: 'Create account', lead: 'Claim your name on Shark Nexus.',
    form: html`<form method="post" action="/register">${csrfField(res)}${registerForm(res, req.query)}
      <label class="check"><input type="checkbox" name="terms" required> I am 13 or over and accept the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a></label>
      <button class="btn block">Create account</button></form>${await nexusButton(req, 'Continue')}`,
    foot: html`Already have an account? <a href="/login">Log in</a>`,
  });
});

async function createUser({ email, username, password, role = 'user', permissions = [] }) {
  const hash = await hashPassword(password);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('INSERT INTO users (email, password_hash, role, permissions) VALUES ($1,$2,$3,$4) RETURNING id', [email, hash, role, permissions]);
    await client.query('INSERT INTO profiles (user_id, username, display_name) VALUES ($1,$2,$2)', [rows[0].id, username]);
    await client.query('COMMIT');
    return rows[0].id;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

function checkSignup(body) {
  const email = String(body.email || '').trim().toLowerCase();
  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  const error = !USERNAME.test(username) ? 'Usernames are 3–24 letters, numbers or underscores.'
    : !EMAIL.test(email) || email.length > 200 ? 'Enter a valid email address.' : passwordProblem(password);
  return { email, username, password, error };
}

async function signup(req, res, data, extra, back) {
  if (await one('SELECT 1 FROM profiles WHERE lower(username)=lower($1)', [data.username])) data.error ||= 'That username is taken.';
  let id;
  if (!data.error) {
    try { id = await createUser({ ...data, ...extra }); }
    catch (e) { if (e.code !== '23505') throw e; data.error = 'An account with that email or username already exists.'; }
  }
  if (data.error) {
    res.flash('error', data.error);
    res.redirect(303, `${back}?username=${encodeURIComponent(data.username)}&email=${encodeURIComponent(data.email)}`);
    return null;
  }
  await startSession(req, res, id);
  return id;
}

router.post('/register', rateLimit('register', 8, 3_600_000), async (req, res) => {
  const data = checkSignup(req.body);
  if (!req.body.terms) data.error ||= 'Please accept the terms to continue.';
  if (await signup(req, res, data, {}, '/register')) {
    res.flash('success', 'Your account is ready. Welcome to Shark Nexus.');
    res.redirect(303, '/dashboard');
  }
});

// One-time creation of the first administrator. Needs ADMIN_SETUP_CODE and is closed once any admin exists.
const setupOpen = async () => !!process.env.ADMIN_SETUP_CODE && !(await one("SELECT 1 FROM users WHERE role='admin'"));

router.get('/admin-setup', async (req, res, next) => {
  if (!(await setupOpen())) return next();
  authPage(req, res, {
    title: 'Administrator setup', lead: 'Create the owner account. You need the ADMIN_SETUP_CODE from your server variables.',
    form: html`<form method="post" action="/admin-setup">${csrfField(res)}
      ${field('Setup code', 'code', { type: 'password', required: true })}${registerForm(res, req.query)}
      <button class="btn block">Create administrator</button></form>`,
    foot: 'This page disappears after the first administrator is created.',
  });
});

router.post('/admin-setup', rateLimit('setup', 8, 3_600_000), async (req, res, next) => {
  if (!(await setupOpen())) return next();
  const data = checkSignup(req.body);
  if (!safeEqual(req.body.code || '', process.env.ADMIN_SETUP_CODE)) data.error = 'That setup code is not correct.';
  const id = await signup(req, res, data, { role: 'admin', permissions: Object.keys(PERMISSIONS) }, '/admin-setup');
  if (id) {
    req.user = { id, email: data.email };
    await audit(req, 'admin.bootstrap', data.email);
    res.flash('success', 'Owner account created. This is your administration panel.');
    res.redirect(303, '/admin');
  }
});

router.post('/logout', async (req, res) => {
  if (req.user) await q('DELETE FROM sessions WHERE token_hash=$1', [req.user.session_hash]);
  setCookie(req, res, 'sn_session', '', 0);
  res.redirect(303, '/');
});

router.get('/reset/:token', async (req, res, next) => {
  if (!(await one('SELECT 1 FROM password_resets WHERE token_hash=$1 AND expires_at > now()', [sha256(req.params.token)]))) return next();
  authPage(req, res, {
    title: 'Set a new password', lead: 'Choose a new password for your account.',
    form: html`<form method="post">${csrfField(res)}${field('New password', 'password', { type: 'password', required: true, min: 10, autocomplete: 'new-password' })}<button class="btn block">Save password</button></form>`,
    foot: '',
  });
});
router.post('/reset/:token', rateLimit('reset', 10, 600_000), async (req, res, next) => {
  const problem = passwordProblem(req.body.password);
  if (problem) { res.flash('error', problem); return res.redirect(303, req.originalUrl); }
  const hash = await hashPassword(req.body.password);
  const row = await one('DELETE FROM password_resets WHERE token_hash=$1 AND expires_at > now() RETURNING user_id', [sha256(req.params.token)]);
  if (!row) return next();
  await q('UPDATE users SET password_hash=$1, password_set=true WHERE id=$2', [hash, row.user_id]);
  await q('DELETE FROM sessions WHERE user_id=$1', [row.user_id]);
  res.flash('success', 'Password changed. Please log in.');
  res.redirect(303, '/login');
});

/* ---------- signed-in area ---------- */

export const accountNav = (req) => {
  const items = [['/dashboard', 'Overview', 'layout-dashboard'], ['/account/settings', 'Account settings', 'settings'], ['/account/security', 'Security', 'shield'], ['/account/connections', 'Connections', 'link'],
    ['/account/plan', 'My plan', 'gem'], ['/account/redeem', 'Redeem a code', 'gift'], ['/account/downloads', 'Downloads', 'download'], ['/account/tickets', 'Support tickets', 'ticket']];
  return html`<aside class="side"><div class="who"><span class="av" style="--h:265">${req.user.display_name[0]?.toUpperCase()}</span><div><b>${req.user.display_name}</b><small>@${req.user.username}</small></div></div>
    <nav aria-label="Account">${items.map(([h, l, i]) => html`<a href="${h}" class="${req.originalUrl.split('?')[0] === h || (h !== '/dashboard' && req.originalUrl.startsWith(`${h}/`)) ? 'on' : ''}">${icon(i)} ${l}</a>`)}</nav></aside>`;
};

const render = (req, res, title, body) => page(req, res, { title, noindex: true, side: accountNav(req), body });

// One answer to "what plan is this person on?": a Community Pro code, Nexus Pro from the app, then any other code.
function currentPlan(voucher, link) {
  const app = appPlan(link);
  if (voucher && (voucher.plan !== 'pro' || !app)) return { name: voucher.plan_name, line: `Code access until ${date(voucher.ends_at)}` };
  if (app) return { name: app.plan_name, line: `From the app. ${appEnds(app)}` };
  return null;
}
const appEnds = (app) => (app.forever ? 'Never runs out' : `${app.renews ? 'Renews' : 'Ends'} ${date(app.until)}`);

router.get('/dashboard', requireUser, async (req, res) => {
  const [latest, counts, tickets, voucher, link] = await Promise.all([
    latestDownload(),
    one(`SELECT count(*) FILTER (WHERE status<>'closed')::int AS open, count(*)::int AS total FROM tickets WHERE user_id=$1`, [req.user.id]),
    q('SELECT * FROM tickets WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 4', [req.user.id]),
    activeVoucher(req.user.id), freshLink(req.user.id),
  ]);
  const plan = currentPlan(voucher, link);
  render(req, res, 'Dashboard', html`<h1>Welcome, ${req.user.display_name}</h1>
    <div class="grid three">
      <a class="card stat" href="/account/plan"><small>Current plan</small><b>${plan?.name || 'Free'}</b><span class="muted">${plan?.line || 'See your plan'}</span></a>
      <a class="card stat" href="/account/tickets"><small>Open tickets</small><b>${counts.open}</b><span class="muted">${counts.total} in total</span></a>
      <a class="card stat" href="${latest ? '/account/downloads' : DOWNLOAD_URL}"><small>Desktop app</small><b>${latest ? `v${latest.version}` : 'Out now'}</b><span class="muted">Windows x64</span></a>
    </div>
    <h2>Quick actions</h2><div class="actions left"><a class="btn" href="/account/settings">${icon('user-pen')} Edit profile</a><a class="btn ghost" href="/account/tickets/new">${icon('plus')} New ticket</a></div>
    <h2>Recent tickets</h2>${table(['Subject', 'Status', 'Updated'], tickets.map((t) => [html`<a href="/account/tickets/${t.id}">${t.subject}</a>`, badge(t.status), dateTime(t.updated_at)]), 'You have not opened any tickets.')}`);
});

router.get('/account', requireUser, (_req, res) => res.redirect(302, '/dashboard'));

const ACCENTS = [['violet', 'Violet'], ['cyan', 'Cyan'], ['blue', 'Electric blue'], ['magenta', 'Magenta']];

router.get('/account/settings', requireUser, (req, res) => {
  const u = req.user;
  render(req, res, 'Account settings', html`<h1>Account settings</h1>
    <form class="card" method="post" action="/account/profile">${csrfField(res)}<h2>Profile</h2>
      <div class="two">${field('Display name', 'display_name', { value: u.display_name, required: true, max: 40 })}${field('Username', 'username', { value: u.username, required: true, max: 24, min: 3 })}</div>
      ${field('Bio', 'bio', { value: u.bio, rows: 3, max: 300 })}
      <div class="two">${field('Country', 'country', { value: u.country, max: 60 })}${field('Website accent theme', 'accent', { options: ACCENTS, value: u.accent })}</div>
      <label class="check"><input type="checkbox" name="email_announcements" ${u.email_announcements ? 'checked' : ''}> Email me product announcements</label>
      <button class="btn">Save profile</button></form>
    <form class="card" method="post" action="/account/email">${csrfField(res)}<h2>Email address</h2>
      ${field('Email', 'email', { type: 'email', value: u.email, required: true, autocomplete: 'email' })}
      ${field('Current password', 'password', { type: 'password', required: true, autocomplete: 'current-password' })}
      <button class="btn">Change email</button></form>
    <p class="muted">Member since ${date(u.created_at)}. To delete your account or export your data, <a href="/contact?type=general">contact us</a>.</p>`);
});

router.post('/account/profile', requireUser, async (req, res) => {
  const b = req.body;
  const clean = (v, n) => String(v || '').trim().slice(0, n);
  const username = clean(b.username, 24);
  const display = clean(b.display_name, 40);
  if (!USERNAME.test(username) || !display) res.flash('error', 'Enter a display name and a username of 3–24 letters, numbers or underscores.');
  else if (await one('SELECT 1 FROM profiles WHERE lower(username)=lower($1) AND user_id<>$2', [username, req.user.id])) res.flash('error', 'That username is taken.');
  else {
    await q('UPDATE profiles SET username=$1, display_name=$2, bio=$3, country=$4, accent=$5, email_announcements=$6 WHERE user_id=$7',
      [username, display, clean(b.bio, 300), clean(b.country, 60), ACCENTS.some((a) => a[0] === b.accent) ? b.accent : 'violet', !!b.email_announcements, req.user.id]);
    res.flash('success', 'Profile saved.');
  }
  res.redirect(303, '/account/settings');
});

// false for accounts made with "Log in with Shark Nexus" until they choose a website password
const passwordSet = async (req) => (await one('SELECT password_set FROM users WHERE id=$1', [req.user.id])).password_set;
const checkCurrentPassword = async (req) => verifyPassword(String(req.body.password || '').slice(0, 200), (await one('SELECT password_hash FROM users WHERE id=$1', [req.user.id])).password_hash);

router.post('/account/email', requireUser, rateLimit('email', 10, 600_000), async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!EMAIL.test(email)) res.flash('error', 'Enter a valid email address.');
  else if (!(await passwordSet(req))) res.flash('error', 'Set a website password under Security first, then change your email.');
  else if (!(await checkCurrentPassword(req))) res.flash('error', 'Your current password is incorrect.');
  else {
    try { await q('UPDATE users SET email=$1 WHERE id=$2', [email, req.user.id]); res.flash('success', 'Email address updated.'); }
    catch (e) { if (e.code !== '23505') throw e; res.flash('error', 'That email is already in use.'); }
  }
  res.redirect(303, '/account/settings');
});

router.get('/account/security', requireUser, async (req, res) => {
  const sessions = await q('SELECT token_hash, user_agent, created_at FROM sessions WHERE user_id=$1 AND expires_at > now() ORDER BY created_at DESC', [req.user.id]);
  const hasPassword = await passwordSet(req);
  render(req, res, 'Security settings', html`<h1>Security</h1>
    <form class="card" method="post" action="/account/password">${csrfField(res)}<h2>${hasPassword ? 'Change password' : 'Set a website password'}</h2>
      ${hasPassword ? field('Current password', 'password', { type: 'password', required: true, autocomplete: 'current-password' })
        : html`<p class="muted">You log in with Shark Nexus. A website password also lets you log in with your email.</p>`}
      ${field('New password', 'new_password', { type: 'password', required: true, min: 10, autocomplete: 'new-password', hint: 'At least 10 characters' })}
      <button class="btn">${hasPassword ? 'Update password' : 'Set password'}</button></form>
    <h2>Signed-in devices</h2>
    ${table(['Browser', 'Signed in', 'This device'], sessions.map((s) => [s.user_agent || 'Unknown', dateTime(s.created_at), s.token_hash === req.user.session_hash ? badge('current') : '']))}
    <form method="post" action="/account/sessions/revoke">${csrfField(res)}<button class="btn ghost" ${sessions.length < 2 ? 'disabled' : ''}>${icon('log-out')} Sign out all other devices</button></form>`);
});

router.post('/account/password', requireUser, rateLimit('password', 10, 600_000), async (req, res) => {
  const problem = passwordProblem(req.body.new_password);
  if (problem) res.flash('error', problem);
  else if ((await passwordSet(req)) && !(await checkCurrentPassword(req))) res.flash('error', 'Your current password is incorrect.');
  else {
    await q('UPDATE users SET password_hash=$1, password_set=true WHERE id=$2', [await hashPassword(req.body.new_password), req.user.id]);
    await q('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [req.user.id, req.user.session_hash]);
    res.flash('success', 'Password updated. Other devices have been signed out.');
  }
  res.redirect(303, '/account/security');
});

router.post('/account/sessions/revoke', requireUser, async (req, res) => {
  await q('DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2', [req.user.id, req.user.session_hash]);
  res.flash('success', 'Other devices have been signed out.');
  res.redirect(303, '/account/security');
});

router.get('/account/redeem', requireUser, async (req, res) => {
  const voucher = await activeVoucher(req.user.id);
  render(req, res, 'Redeem a code', html`<h1>Redeem a code</h1>
    ${voucher ? html`<div class="card"><small class="muted">Active from your code</small><h2>${voucher.plan_name}</h2><p>Access until ${date(voucher.ends_at)}.</p></div>` : ''}
    <form class="card" method="post" action="/account/redeem">${csrfField(res)}
      ${field('Code', 'code', { required: true, max: 60, placeholder: 'SNX-XXXX-XXXX-XXXX' })}<button class="btn">${icon('gift')} Redeem</button></form>`);
});

router.post('/account/redeem', requireUser, rateLimit('redeem', 10, 600_000), async (req, res) => {
  const result = await redeemCode(req.user.id, req.body.code);
  if (result.error) res.flash('error', result.error);
  else res.flash('success', `Code redeemed. You have ${result.planName} until ${date(result.endsAt)}.`);
  res.redirect(303, '/account/redeem');
});

// Plans live in the Shark Nexus app. This page only shows them; nothing is bought or changed here.
router.get('/account/plan', requireUser, async (req, res) => {
  const [voucher, link, ready] = await Promise.all([activeVoucher(req.user.id), freshLink(req.user.id, 15_000), nexusReady(req)]);
  const plan = currentPlan(voucher, link);
  const pro = appPlan(link);
  const boosts = link?.subscription?.boosts;
  const action = link ? 'Reconnect' : 'Link';
  render(req, res, 'My plan', html`<h1>My plan</h1>
    <div class="card"><small class="muted">Current plan</small><h2>${plan?.name || 'Free'}</h2><p class="muted">${plan?.line || 'You are on the Free plan.'}</p></div>
    ${link?.token ? html`<div class="card"><h2>In the Shark Nexus app</h2><p class="muted">Linked to @${link.username}</p>
      <dl class="app-plan"><dt>Nexus Pro</dt><dd>${pro ? html`${badge('active')} ${appEnds(pro)}` : 'Not active'}</dd>
        <dt>Paid boosts</dt><dd>${boosts ? `${boosts.count}, ${boosts.renews ? 'renews' : 'ends'} ${date(boosts.until)}` : 'None'}</dd></dl>
      ${pro?.late ? html`<p class="notice">${icon('triangle-alert')} <span>Your last app payment failed. Update your card in the app to keep Pro.</span></p>` : ''}
      <p class="muted">To change it, open Settings &gt; Nexus Pro in the app.</p>
      <div class="actions left"><a class="btn ghost" href="${APP_URL}/app/">${icon('external-link')} Open the app</a></div></div>`
    : html`<div class="card"><h2>Shark Nexus app</h2><p class="muted">${action} your app account to see your Nexus Pro and boosts here.</p>
      ${ready ? html`<div class="actions left"><a class="btn" href="/account/connections">${icon('link')} ${action} Shark Nexus</a></div>` : ''}</div>`}`);
});
// the old subscription and payment pages are gone; keep bookmarks working
router.get('/account/subscription', (_req, res) => res.redirect(302, '/account/plan'));
router.get('/account/payments', (_req, res) => res.redirect(302, '/dashboard'));

router.get('/account/downloads', requireUser, async (req, res) => {
  const list = await q('SELECT * FROM downloads WHERE published AND (external_url IS NOT NULL OR file_name IS NOT NULL) ORDER BY created_at DESC LIMIT 10');
  render(req, res, 'Downloads', html`<h1>Application downloads</h1>
    ${list.length ? table(['Version', 'Released', 'Platform', 'Download'], list.map((d) => [d.version, date(d.created_at), 'Windows x64', html`<a class="btn sm" href="/download/windows/${d.id}">${icon('download')} Download</a>`]), '')
      : html`<p><a class="btn" href="${DOWNLOAD_URL}">${icon('download')} Download Shark Nexus</a></p>`}
    <p><a class="link" href="/download">System requirements and release notes ${icon('arrow-right')}</a></p>`);
});

export const TICKET_CATEGORIES = [['account', 'Account'], ['technical', 'Technical'], ['community', 'Community'], ['other', 'Other']];

router.get('/account/tickets', requireUser, async (req, res) => {
  const tickets = await q('SELECT * FROM tickets WHERE user_id=$1 ORDER BY updated_at DESC', [req.user.id]);
  render(req, res, 'Support tickets', html`<div class="title-row"><h1>Support tickets</h1><a class="btn" href="/account/tickets/new">${icon('plus')} New ticket</a></div>
    ${table(['#', 'Subject', 'Category', 'Status', 'Updated'], tickets.map((t) => [t.id, html`<a href="/account/tickets/${t.id}">${t.subject}</a>`, t.category, badge(t.status), dateTime(t.updated_at)]), 'You have not opened any tickets.')}`);
});

router.get('/account/tickets/new', requireUser, (req, res) => {
  render(req, res, 'New support ticket', html`<h1>New ticket</h1>
    <form class="card" method="post" action="/account/tickets">${csrfField(res)}
      ${field('Category', 'category', { options: TICKET_CATEGORIES, value: 'technical' })}
      ${field('Subject', 'subject', { required: true, max: 150 })}
      ${field('Describe the problem', 'body', { rows: 7, required: true, max: 5000 })}
      <button class="btn">${icon('send')} Submit ticket</button></form>`);
});

router.post('/account/tickets', requireUser, rateLimit('ticket', 10, 3_600_000), async (req, res) => {
  const subject = String(req.body.subject || '').trim().slice(0, 150);
  const body = String(req.body.body || '').trim().slice(0, 5000);
  const category = TICKET_CATEGORIES.some((c) => c[0] === req.body.category) ? req.body.category : 'other';
  if (!subject || !body) { res.flash('error', 'A subject and description are required.'); return res.redirect(303, '/account/tickets/new'); }
  const t = await one('INSERT INTO tickets (user_id, subject, category) VALUES ($1,$2,$3) RETURNING id', [req.user.id, subject, category]);
  await q('INSERT INTO ticket_messages (ticket_id, author_id, body) VALUES ($1,$2,$3)', [t.id, req.user.id, body]);
  res.flash('success', 'Ticket submitted. Replies will appear here.');
  res.redirect(303, `/account/tickets/${t.id}`);
});

export const thread = (messages) => html`<ol class="thread">${messages.map((m) => html`<li class="card ${m.staff ? 'staff' : ''}"><p><b>${m.staff ? 'Shark Nexus Support' : m.display_name || 'Former user'}</b> <small class="muted">${dateTime(m.created_at)}</small></p><p class="pre">${m.body}</p></li>`)}</ol>`;
export const ticketMessages = (id) => q('SELECT m.*, p.display_name FROM ticket_messages m LEFT JOIN profiles p ON p.user_id=m.author_id WHERE ticket_id=$1 ORDER BY m.id', [id]);
const ownTicket = (req) => one('SELECT * FROM tickets WHERE id=$1 AND user_id=$2', [Number(req.params.id) || 0, req.user.id]);

router.get('/account/tickets/:id', requireUser, async (req, res, next) => {
  const t = await ownTicket(req);
  if (!t) return next();
  render(req, res, `Ticket #${t.id}`, html`<p class="crumbs"><a href="/account/tickets">Support tickets</a> / #${t.id}</p>
    <div class="title-row"><h1>${t.subject}</h1>${badge(t.status)}</div>${thread(await ticketMessages(t.id))}
    <form class="card" method="post" action="/account/tickets/${t.id}/reply">${csrfField(res)}
      ${field(t.status === 'closed' ? 'Reply to reopen this ticket' : 'Your reply', 'body', { rows: 4, required: true, max: 5000 })}<button class="btn">Send reply</button></form>
    ${t.status !== 'closed' ? html`<form method="post" action="/account/tickets/${t.id}/close">${csrfField(res)}<button class="btn ghost">Close ticket</button></form>` : ''}`);
});

router.post('/account/tickets/:id/reply', requireUser, rateLimit('reply', 30, 600_000), async (req, res, next) => {
  const t = await ownTicket(req);
  if (!t) return next();
  const body = String(req.body.body || '').trim().slice(0, 5000);
  if (body) {
    await q('INSERT INTO ticket_messages (ticket_id, author_id, body) VALUES ($1,$2,$3)', [t.id, req.user.id, body]);
    await q("UPDATE tickets SET status='open', updated_at=now() WHERE id=$1", [t.id]);
  }
  res.redirect(303, `/account/tickets/${t.id}`);
});

router.post('/account/tickets/:id/close', requireUser, async (req, res, next) => {
  const t = await ownTicket(req);
  if (!t) return next();
  await q("UPDATE tickets SET status='closed', updated_at=now() WHERE id=$1", [t.id]);
  res.flash('success', 'Ticket closed.');
  res.redirect(303, `/account/tickets/${t.id}`);
});
