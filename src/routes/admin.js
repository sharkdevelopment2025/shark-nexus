import { Router } from 'express';
import { createHash } from 'node:crypto';
import busboy from 'busboy';
import { q, one, pool } from '../db.js';
import { html, raw, icon, money, date, dateTime, bytes } from '../lib/html.js';
import { page, field, csrfField, badge, table, baseUrl } from '../views/layout.js';
import { requirePermission, can, audit, token, sha256, PERMISSIONS, parseCookies, safeEqual } from '../lib/auth.js';
import { getSettings, getPlans, HELP_CATEGORIES, CONTACT_TYPES } from './public.js';
import { randomCode, normaliseCode } from '../lib/codes.js';
import { thread, ticketMessages } from './account.js';
import { stripeStatus, connectWebhook } from './billing.js';

export const router = Router();
// every /admin route requires an administrator; sections add their own permission on top
router.use('/admin', requirePermission());

const NAV = [
  ['/admin', 'Overview', 'gauge'],
  ['/admin/users', 'Users', 'users', 'users'],
  ['/admin/subscriptions', 'Subscriptions', 'gem', 'billing'],
  ['/admin/payments', 'Payments', 'receipt', 'billing'],
  ['/admin/pricing', 'Pricing', 'tag', 'billing'],
  ['/admin/codes', 'Redeem codes', 'gift', 'billing'],
  ['/admin/tickets', 'Tickets', 'ticket', 'support'],
  ['/admin/messages', 'Contact inbox', 'mail', 'support'],
  ['/admin/content', 'Site content', 'file-text', 'content'],
  ['/admin/announcements', 'Announcements', 'megaphone', 'content'],
  ['/admin/features', 'Features', 'sparkles', 'content'],
  ['/admin/installers', 'Installers', 'package', 'content'],
  ['/admin/releases', 'Release notes', 'scroll-text', 'content'],
  ['/admin/faqs', 'FAQs', 'circle-help', 'content'],
  ['/admin/articles', 'Help articles', 'book-open', 'content'],
  ['/admin/admins', 'Administrators', 'key-round', 'admins'],
  ['/admin/audit', 'Audit log', 'history', 'admins'],
];
const render = (req, res, title, body) => page(req, res, {
  title: `${title} · Admin`, noindex: true,
  side: html`<aside class="side"><div class="who">${icon('shield-check')}<div><b>Admin panel</b><small>${req.user.email}</small></div></div>
    <nav aria-label="Admin">${NAV.filter((n) => !n[3] || can(req.user, n[3])).map(([h, l, i]) => html`<a href="${h}" class="${req.path === h || (h !== '/admin' && req.path.startsWith(`${h}/`)) ? 'on' : ''}">${icon(i)} ${l}</a>`)}</nav></aside>`,
  body,
});
const back = (res, url, type, text) => { res.flash(type, text); res.redirect(303, url); };
const id = (req) => { const n = Number(req.params.id); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : 0; };
const stat = (label, value, note) => html`<div class="card stat"><small>${label}</small><b>${value}</b>${note ? html`<span class="muted">${note}</span>` : ''}</div>`;
const ACTIVE = "('active','trialing','past_due')";
// everyone on a paid plan, whether they pay for it or redeemed a code
const HOLDERS = `SELECT user_id, plan FROM subscriptions WHERE status IN ${ACTIVE} UNION SELECT user_id, plan FROM redemptions WHERE ends_at > now()`;

router.get('/admin', async (req, res) => {
  const [u, s, rev, t, recent] = await Promise.all([
    one(`SELECT count(*)::int total, count(*) FILTER (WHERE created_at > now()-interval '7 days')::int week, count(*) FILTER (WHERE created_at > now()-interval '30 days')::int AS month,
      count(*) FILTER (WHERE status='suspended')::int suspended,
      count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM (${HOLDERS}) h WHERE h.user_id=users.id))::int free FROM users`),
    one(`SELECT count(*)::int active,
      (SELECT count(DISTINCT user_id)::int FROM (${HOLDERS}) h WHERE plan='pro') pro, (SELECT count(DISTINCT user_id)::int FROM (${HOLDERS}) h WHERE plan='community') community,
      coalesce(sum(CASE WHEN billing_interval='year' THEN amount_pence/12.0 ELSE amount_pence END) FILTER (WHERE status IN ('active','past_due') AND NOT cancel_at_period_end),0)::int mrr
      FROM subscriptions WHERE status IN ${ACTIVE}`),
    one(`SELECT coalesce(sum(amount_pence) FILTER (WHERE status='paid'),0)::bigint AS total, coalesce(sum(amount_pence) FILTER (WHERE status='paid' AND created_at > now()-interval '30 days'),0)::bigint AS month,
      count(*) FILTER (WHERE status='failed')::int failed FROM payments`),
    one(`SELECT count(*) FILTER (WHERE status='open')::int open, count(*) FILTER (WHERE status='pending')::int pending, count(*) FILTER (WHERE status='closed')::int closed,
      count(*) FILTER (WHERE status<>'closed' AND priority='urgent')::int urgent FROM tickets`),
    q(`SELECT u.id, u.email, u.created_at, p.username FROM users u JOIN profiles p ON p.user_id=u.id ORDER BY u.created_at DESC LIMIT 6`),
  ]);
  const messages = (await one("SELECT count(*)::int n FROM contact_messages WHERE status='new'")).n;
  render(req, res, 'Overview', html`<h1>Overview</h1>
    <h2>Users</h2><div class="grid four">${stat('Registered users', u.total, `${u.suspended} suspended`)}${stat('New registrations', u.week, `last 7 days · ${u.month} in 30`)}${stat('Free users', u.free)}${stat('Active subscriptions', s.active)}${stat('Nexus Pro users', s.pro)}${stat('Community Pro users', s.community)}</div>
    <h2>Revenue</h2><div class="grid four">${stat('Total collected', money(rev.total))}${stat('Last 30 days', money(rev.month))}${stat('Monthly recurring', money(s.mrr), 'from renewing subscriptions')}${stat('Failed payments', rev.failed)}</div>
    <h2>Support</h2><div class="grid four">${stat('Open tickets', t.open, `${t.urgent} urgent`)}${stat('Awaiting customer', t.pending)}${stat('Closed tickets', t.closed)}${stat('New contact messages', messages)}</div>
    ${can(req.user, 'users') ? html`<h2>Latest registrations</h2>${table(['User', 'Email', 'Joined'], recent.map((r) => [html`<a href="/admin/users/${r.id}">${r.username}</a>`, r.email, dateTime(r.created_at)]))}` : ''}`);
});

/* ---------- users ---------- */
router.get('/admin/users', requirePermission('users'), async (req, res) => {
  const term = String(req.query.q || '').trim().slice(0, 100);
  const pageNo = Math.min(Math.max(Number.parseInt(req.query.page, 10) || 1, 1), 100000);
  const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
  const users = await q(`SELECT u.id, u.email, u.status, u.role, u.created_at, p.username,
      (SELECT plan FROM (${HOLDERS}) h WHERE h.user_id=u.id ORDER BY (plan='community') DESC LIMIT 1) plan
    FROM users u JOIN profiles p ON p.user_id=u.id WHERE u.email ILIKE $1 OR p.username ILIKE $1 OR p.display_name ILIKE $1 ORDER BY u.created_at DESC LIMIT 26 OFFSET $2`, [like, (pageNo - 1) * 25]);
  render(req, res, 'Users', html`<h1>User management</h1>
    <form class="search" role="search"><label class="sr" for="q">Search users</label>${icon('search')}<input id="q" name="q" type="search" value="${term}" placeholder="Email, username or name"><button class="btn">Search</button></form>
    ${table(['Username', 'Email', 'Plan', 'Role', 'Status', 'Joined'], users.slice(0, 25).map((u) => [html`<a href="/admin/users/${u.id}">${u.username}</a>`, u.email, u.plan || 'free', u.role, badge(u.status), date(u.created_at)]), 'No users match.')}
    <p class="pager">${pageNo > 1 ? html`<a class="btn ghost sm" href="?q=${encodeURIComponent(term)}&page=${pageNo - 1}">Previous</a>` : ''}${users.length > 25 ? html`<a class="btn ghost sm" href="?q=${encodeURIComponent(term)}&page=${pageNo + 1}">Next</a>` : ''}</p>`);
});

const findUser = (uid) => one('SELECT u.*, p.username, p.display_name, p.bio, p.country FROM users u JOIN profiles p ON p.user_id=u.id WHERE u.id=$1', [uid]);

async function userView(req, res, u, resetLink) {
  const [subs, payments, tickets, redeemed] = await Promise.all([
    q('SELECT * FROM subscriptions WHERE user_id=$1 ORDER BY created_at DESC', [u.id]),
    q('SELECT * FROM payments WHERE user_id=$1 ORDER BY created_at DESC LIMIT 20', [u.id]),
    q('SELECT * FROM tickets WHERE user_id=$1 ORDER BY updated_at DESC LIMIT 20', [u.id]),
    q('SELECT r.*, c.code FROM redemptions r JOIN redeem_codes c ON c.id=r.code_id WHERE r.user_id=$1 ORDER BY r.created_at DESC', [u.id]),
  ]);
  render(req, res, u.username, html`<p class="crumbs"><a href="/admin/users">Users</a> / ${u.username}</p>
    <div class="title-row"><h1>${u.display_name}</h1>${badge(u.status)}</div>
    <div class="card"><dl><dt>Username</dt><dd>${u.username}</dd><dt>Email</dt><dd>${u.email}</dd><dt>Role</dt><dd>${u.role}</dd><dt>Country</dt><dd>${u.country || '—'}</dd><dt>Bio</dt><dd>${u.bio || '—'}</dd><dt>Joined</dt><dd>${dateTime(u.created_at)}</dd><dt>Last sign-in</dt><dd>${dateTime(u.last_login_at)}</dd></dl>
      ${resetLink ? html`<div class="notice">${icon('link')} <span>One-time password reset link, valid for 1 hour. Send it only to the verified account owner:<br><code>${resetLink}</code></span></div>` : ''}
      <div class="actions left">
        ${u.id === req.user.id ? html`<span class="muted">This is your own account.</span>` : u.role === 'admin' && !can(req.user, 'admins') ? html`<span class="muted">Only an administrator manager can change this account.</span>` : html`
          <form method="post" action="/admin/users/${u.id}/status" ${u.status === 'active' ? raw('data-confirm="Suspend this account and sign it out everywhere?"') : ''}>${csrfField(res)}<input type="hidden" name="status" value="${u.status === 'active' ? 'suspended' : 'active'}"><button class="btn ${u.status === 'active' ? 'danger' : ''}">${u.status === 'active' ? 'Suspend account' : 'Reinstate account'}</button></form>
          <form method="post" action="/admin/users/${u.id}/reset">${csrfField(res)}<button class="btn ghost">Create password reset link</button></form>`}
      </div></div>
    <h2>Subscriptions</h2>${table(['Plan', 'Billing', 'Status', 'Amount', 'Period end'], subs.map((s) => [s.plan, s.billing_interval, badge(s.status), money(s.amount_pence), date(s.current_period_end)]), 'No subscriptions.')}
    <h2>Redeemed codes</h2>${table(['Code', 'Plan', 'Redeemed', 'Access until'], redeemed.map((r) => [r.code, r.plan, date(r.created_at), date(r.ends_at)]), 'No codes redeemed.')}
    <h2>Payments</h2>${table(['Date', 'Amount', 'Status'], payments.map((p) => [date(p.created_at), money(p.amount_pence), badge(p.status)]), 'No payments.')}
    <h2>Tickets</h2>${table(['Subject', 'Status'], tickets.map((t) => [can(req.user, 'support') ? html`<a href="/admin/tickets/${t.id}">${t.subject}</a>` : t.subject, badge(t.status)]), 'No tickets.')}`);
}

router.get('/admin/users/:id', requirePermission('users'), async (req, res, next) => {
  const u = await findUser(id(req));
  return u ? userView(req, res, u) : next();
});

const manageable = async (req) => {
  const u = await findUser(id(req));
  return u && u.id !== req.user.id && (u.role !== 'admin' || can(req.user, 'admins')) ? u : null;
};

router.post('/admin/users/:id/status', requirePermission('users'), async (req, res, next) => {
  const u = await manageable(req);
  if (!u) return next();
  const status = req.body.status === 'suspended' ? 'suspended' : 'active';
  await q('UPDATE users SET status=$1 WHERE id=$2', [status, u.id]);
  if (status === 'suspended') await q('DELETE FROM sessions WHERE user_id=$1', [u.id]);
  await audit(req, `user.${status === 'suspended' ? 'suspend' : 'reinstate'}`, u.email);
  back(res, `/admin/users/${u.id}`, 'success', status === 'suspended' ? 'Account suspended.' : 'Account reinstated.');
});

router.post('/admin/users/:id/reset', requirePermission('users'), async (req, res, next) => {
  const u = await manageable(req);
  if (!u) return next();
  const t = token();
  await q('DELETE FROM password_resets WHERE user_id=$1', [u.id]);
  await q("INSERT INTO password_resets VALUES ($1,$2, now()+interval '1 hour')", [sha256(t), u.id]);
  await audit(req, 'user.reset_link', u.email);
  await userView(req, res, u, `${baseUrl(req)}/reset/${t}`);
});

/* ---------- administrators ---------- */
router.get('/admin/admins', requirePermission('admins'), async (req, res) => {
  const admins = await q("SELECT u.id, u.email, u.permissions, p.username FROM users u JOIN profiles p ON p.user_id=u.id WHERE role='admin' ORDER BY u.id");
  const boxes = (selected) => html`<fieldset class="perms"><legend class="sr">Permissions</legend>${Object.entries(PERMISSIONS).map(([k, l]) => html`<label class="check"><input type="checkbox" name="perm_${k}" ${selected.includes(k) ? 'checked' : ''}> ${l}</label>`)}</fieldset>`;
  render(req, res, 'Administrators', html`<h1>Administrators</h1><p class="muted">Every administrator can see the overview. Tick what else each one may do.</p>
    ${admins.map((a) => html`<form class="card" method="post" action="/admin/admins">${csrfField(res)}<input type="hidden" name="email" value="${a.email}"><h2>${a.username} <small class="muted">${a.email}</small></h2>${boxes(a.permissions)}
      ${a.id === req.user.id ? html`<p class="muted">You cannot change your own permissions.</p>` : html`<div class="actions left"><button class="btn">Save</button><button class="btn danger" name="remove" value="1">Remove administrator</button></div>`}</form>`)}
    <form class="card" method="post" action="/admin/admins">${csrfField(res)}<h2>Add an administrator</h2><p class="muted">They need a Shark Nexus account first.</p>${field('Account email', 'email', { type: 'email', required: true })}${boxes([])}<button class="btn">Grant access</button></form>`);
});

router.post('/admin/admins', requirePermission('admins'), async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const u = await one('SELECT id FROM users WHERE email=$1', [email]);
  if (!u) return back(res, '/admin/admins', 'error', 'No account uses that email.');
  if (u.id === req.user.id) return back(res, '/admin/admins', 'error', 'You cannot change your own permissions.');
  const perms = req.body.remove ? [] : Object.keys(PERMISSIONS).filter((k) => req.body[`perm_${k}`]);
  await q('UPDATE users SET role=$1, permissions=$2 WHERE id=$3', [req.body.remove ? 'user' : 'admin', perms, u.id]);
  await audit(req, req.body.remove ? 'admin.remove' : 'admin.permissions', `${email} [${perms.join(', ')}]`);
  back(res, '/admin/admins', 'success', 'Administrator access updated.');
});

router.get('/admin/audit', requirePermission('admins'), async (req, res) => {
  const logs = await q('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 300');
  render(req, res, 'Audit log', html`<h1>Audit log</h1><p class="muted">The 300 most recent administrator actions.</p>
    ${table(['When', 'Who', 'Action', 'Target', 'IP'], logs.map((l) => [dateTime(l.created_at), l.actor_email, l.action, l.target, l.ip]), 'No actions recorded yet.')}`);
});

/* ---------- billing ---------- */
router.get('/admin/subscriptions', requirePermission('billing'), async (req, res) => {
  const filter = ['active', 'cancelling', 'canceled', 'past_due'].includes(req.query.status) ? req.query.status : '';
  const where = { '': 'true', active: "s.status='active' AND NOT s.cancel_at_period_end", cancelling: "s.cancel_at_period_end AND s.status<>'canceled'", canceled: "s.status='canceled'", past_due: "s.status IN ('past_due','unpaid','incomplete')" }[filter];
  const subs = await q(`SELECT s.*, u.email FROM subscriptions s JOIN users u ON u.id=s.user_id WHERE ${where} ORDER BY s.updated_at DESC LIMIT 200`);
  render(req, res, 'Subscriptions', html`<h1>Subscriptions</h1>
    <nav class="filters" aria-label="Filter">${[['', 'All'], ['active', 'Active'], ['cancelling', 'Cancelling'], ['canceled', 'Cancellations'], ['past_due', 'Payment problems']].map(([v, l]) => html`<a class="${filter === v ? 'on' : ''}" href="?status=${v}">${l}</a>`)}</nav>
    ${table(['Customer', 'Plan', 'Billing', 'Amount', 'Status', 'Period end', 'Cancelled'], subs.map((s) => [html`<a href="/admin/users/${s.user_id}">${s.email}</a>`, s.plan, s.billing_interval, money(s.amount_pence), html`${badge(s.status)}${s.cancel_at_period_end ? badge('cancelling') : ''}`, date(s.current_period_end), date(s.canceled_at)]), 'No subscriptions to show.')}`);
});

router.get('/admin/payments', requirePermission('billing'), async (req, res) => {
  const failed = req.query.status === 'failed';
  const rows = await q(`SELECT p.*, u.email FROM payments p LEFT JOIN users u ON u.id=p.user_id ${failed ? "WHERE p.status='failed'" : ''} ORDER BY p.created_at DESC LIMIT 200`);
  const status = await stripeStatus();
  render(req, res, 'Payments', html`<h1>Payments</h1>
    <div class="card"><h2>Stripe connection</h2>
      <dl><dt>Secret key</dt><dd>${status.key ? badge(status.mode) : html`${badge('missing')} Add <code>STRIPE_SECRET_KEY</code> to the server variables to take payments.`}</dd>
      <dt>API check</dt><dd>${!status.key ? '—' : status.ok ? badge('connected') : html`${badge('failed')} ${status.error}`}</dd>
      <dt>Webhook</dt><dd>${status.webhook ? badge('configured') : html`${badge('missing')} Renewals, failures and cancellations will not sync until it is set up.`}</dd></dl>
      ${status.ok && !status.webhook ? html`<form method="post" action="/admin/payments/webhook">${csrfField(res)}<button class="btn">Set up Stripe webhook</button></form>` : ''}</div>
    <nav class="filters" aria-label="Filter"><a class="${failed ? '' : 'on'}" href="?">All payments</a><a class="${failed ? 'on' : ''}" href="?status=failed">Failures</a></nav>
    ${table(['Date', 'Customer', 'Description', 'Amount', 'Status', 'Reason', 'Invoice'], rows.map((p) => [dateTime(p.created_at), p.email || 'Deleted account', p.description, money(p.amount_pence), badge(p.status), p.failure_reason || '—', p.hosted_url ? html`<a href="${p.hosted_url}" rel="noopener">View</a>` : '—']), 'No payments recorded.')}`);
});

router.post('/admin/payments/webhook', requirePermission('billing'), async (req, res) => {
  try {
    await connectWebhook(baseUrl(req));
    await audit(req, 'stripe.webhook_connect', `${baseUrl(req)}/stripe/webhook`);
    back(res, '/admin/payments', 'success', 'Stripe webhook created.');
  } catch (e) { back(res, '/admin/payments', 'error', `Stripe refused: ${e.message}`); }
});

router.get('/admin/pricing', requirePermission('billing'), async (req, res) => {
  const plans = await getPlans();
  render(req, res, 'Pricing', html`<h1>Pricing</h1><p class="muted">New checkouts use these prices immediately. Existing subscribers keep their current price until they change plan.</p>
    ${plans.map((p) => html`<form class="card" method="post" action="/admin/pricing/${p.id}">${csrfField(res)}<h2>${p.name}</h2>
      <div class="two">${field('Name', 'name', { value: p.name, required: true, max: 40 })}${field('Tagline', 'tagline', { value: p.tagline, required: true, max: 120 })}</div>
      ${p.id === 'free' ? '' : html`<div class="two">${field('Monthly price (£)', 'monthly', { type: 'text', value: (p.monthly_pence / 100).toFixed(2), required: true })}${field('Annual price (£)', 'annual', { type: 'text', value: (p.annual_pence / 100).toFixed(2), required: true })}</div>`}
      ${field('Features (one per line)', 'features', { rows: 7, value: p.features, required: true, max: 2000 })}<button class="btn">Save ${p.name}</button></form>`)}`);
});

router.post('/admin/pricing/:plan', requirePermission('billing'), async (req, res, next) => {
  const p = await one('SELECT * FROM plans WHERE id=$1', [req.params.plan]);
  if (!p) return next();
  const pence = (v) => (/^\d{1,5}(\.\d{1,2})?$/.test(String(v || '').trim()) ? Math.round(Number(v) * 100) : NaN);
  const monthly = p.id === 'free' ? 0 : pence(req.body.monthly);
  const annual = p.id === 'free' ? 0 : pence(req.body.annual);
  if (p.id !== 'free' && !(monthly >= 30 && annual >= 30)) return back(res, '/admin/pricing', 'error', 'Prices must be amounts of at least £0.30.');
  const clean = (v, n, d) => String(v || '').replace(/\r/g, '').trim().slice(0, n) || d;
  await q('UPDATE plans SET name=$1, tagline=$2, monthly_pence=$3, annual_pence=$4, features=$5 WHERE id=$6', [clean(req.body.name, 40, p.name), clean(req.body.tagline, 120, p.tagline), monthly, annual, clean(req.body.features, 2000, p.features), p.id]);
  await audit(req, 'pricing.update', `${p.id}: ${money(monthly)}/month, ${money(annual)}/year`);
  back(res, '/admin/pricing', 'success', 'Pricing saved.');
});

/* ---------- redeem codes ---------- */
router.get('/admin/codes', requirePermission('billing'), async (req, res) => {
  const [plans, codes, used] = await Promise.all([
    getPlans(),
    q(`SELECT c.*, p.name AS plan_name, (c.expires_at IS NOT NULL AND c.expires_at <= now()) AS expired FROM redeem_codes c JOIN plans p ON p.id=c.plan ORDER BY c.id DESC LIMIT 300`),
    q('SELECT r.*, c.code, u.email FROM redemptions r JOIN redeem_codes c ON c.id=r.code_id JOIN users u ON u.id=r.user_id ORDER BY r.created_at DESC LIMIT 100'),
  ]);
  const state = (c) => (!c.active ? 'disabled' : c.expired ? 'expired' : c.uses >= c.max_uses ? 'used up' : 'active');
  render(req, res, 'Redeem codes', html`<h1>Redeem codes</h1><p class="muted">Members enter a code on their Subscription page to get a paid plan for free, for the number of days you choose.</p>
    <form class="card" method="post" action="/admin/codes">${csrfField(res)}<h2>Create codes</h2>
      <div class="two">${field('Plan', 'plan', { options: plans.filter((p) => p.id !== 'free').map((p) => [p.id, p.name]) })}${field('Days of access', 'days', { type: 'number', value: 30, required: true })}
      ${field('How many codes', 'quantity', { type: 'number', value: 1, required: true, hint: 'Up to 100 at once' })}${field('People who can use each code', 'max_uses', { type: 'number', value: 1, required: true })}
      ${field('Your own code (optional)', 'code', { max: 40, hint: 'Leave blank for a random code. Only when making one.' })}${field('Last day it can be redeemed (optional)', 'expires', { type: 'date' })}</div>
      ${field('Note (only admins see this)', 'note', { max: 120 })}
      <button class="btn">${icon('plus')} Create</button></form>
    <h2>Codes</h2>${table(['Code', 'Plan', 'Days', 'Used', 'Expires', 'Note', 'Status', ''], codes.map((c) => [html`<code>${c.code}</code>`, c.plan_name, c.days, `${c.uses} of ${c.max_uses}`, c.expires_at ? date(c.expires_at) : 'Never', c.note, badge(state(c)),
      html`<form method="post" action="/admin/codes/${c.id}/toggle">${csrfField(res)}<button class="btn sm ghost">${c.active ? 'Disable' : 'Enable'}</button></form>`]), 'No codes yet.')}
    <p class="muted">Disabling a code stops new redemptions. People who already used it keep their time.</p>
    <h2>Recent redemptions</h2>${table(['When', 'Member', 'Code', 'Access until'], used.map((r) => [dateTime(r.created_at), html`<a href="/admin/users/${r.user_id}">${r.email}</a>`, r.code, date(r.ends_at)]), 'Nobody has redeemed a code yet.')}`);
});

router.post('/admin/codes', requirePermission('billing'), async (req, res) => {
  const b = req.body;
  const fail = (text) => back(res, '/admin/codes', 'error', text);
  const whole = (v, max) => (/^\d{1,6}$/.test(String(v || '').trim()) && Number(v) >= 1 && Number(v) <= max ? Number(v) : 0);
  const days = whole(b.days, 3650), quantity = whole(b.quantity, 100), maxUses = whole(b.max_uses, 100000);
  if (!days || !quantity || !maxUses) return fail('Use 1–3650 days, 1–100 codes and 1–100000 people per code.');
  const plan = await one("SELECT id FROM plans WHERE id=$1 AND id<>'free'", [String(b.plan)]);
  if (!plan) return fail('Choose a plan.');
  const own = normaliseCode(b.code);
  if (own && (quantity > 1 || !/^[A-Z0-9-]{6,40}$/.test(own))) return fail('Your own code needs 6–40 letters, numbers or dashes, and only one can be made at a time.');
  let expires = null;
  if (b.expires) {
    expires = new Date(`${b.expires}T23:59:59Z`);
    if (Number.isNaN(expires.getTime()) || expires < new Date()) return fail('The last redeem day must be today or later.');
  }
  const made = [];
  for (let i = 0; i < quantity; i++) {
    const row = await one('INSERT INTO redeem_codes (code, plan, days, max_uses, note, expires_at) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (code) DO NOTHING RETURNING code',
      [own || randomCode(), plan.id, days, maxUses, String(b.note || '').trim().slice(0, 120), expires]);
    if (row) made.push(row.code);
  }
  if (!made.length) return fail('That code already exists.');
  await audit(req, 'codes.create', `${made.length} × ${plan.id}, ${days} days`);
  back(res, '/admin/codes', 'success', made.length === 1 ? `Code created: ${made[0]}` : `${made.length} codes created. They are at the top of the list.`);
});

router.post('/admin/codes/:id/toggle', requirePermission('billing'), async (req, res, next) => {
  const c = await one('UPDATE redeem_codes SET active = NOT active WHERE id=$1 RETURNING code, active', [id(req)]);
  if (!c) return next();
  await audit(req, c.active ? 'codes.enable' : 'codes.disable', c.code);
  back(res, '/admin/codes', 'success', c.active ? 'Code enabled.' : 'Code disabled.');
});

/* ---------- support ---------- */
router.get('/admin/tickets', requirePermission('support'), async (req, res) => {
  const filter = ['open', 'pending', 'closed', 'mine'].includes(req.query.status) ? req.query.status : '';
  const rows = await q(`SELECT t.*, u.email, a.email assignee FROM tickets t JOIN users u ON u.id=t.user_id LEFT JOIN users a ON a.id=t.assignee_id
    WHERE CASE $1 WHEN '' THEN true WHEN 'mine' THEN t.assignee_id=$2 AND t.status<>'closed' ELSE t.status=$1 END
    ORDER BY (t.status='closed'), array_position(ARRAY['urgent','high','normal','low'], t.priority), t.updated_at DESC LIMIT 200`, [filter, req.user.id]);
  render(req, res, 'Tickets', html`<h1>Support tickets</h1>
    <nav class="filters" aria-label="Filter">${[['', 'All'], ['open', 'Open'], ['pending', 'Awaiting customer'], ['closed', 'Closed'], ['mine', 'Assigned to me']].map(([v, l]) => html`<a class="${filter === v ? 'on' : ''}" href="?status=${v}">${l}</a>`)}</nav>
    ${table(['#', 'Subject', 'Customer', 'Priority', 'Status', 'Assigned', 'Updated'], rows.map((t) => [t.id, html`<a href="/admin/tickets/${t.id}">${t.subject}</a>`, t.email, badge(t.priority), badge(t.status), t.assignee || '—', dateTime(t.updated_at)]), 'No tickets here.')}`);
});

const supportStaff = () => q("SELECT id, email FROM users WHERE role='admin' AND 'support'=ANY(permissions) AND status='active' ORDER BY email");

router.get('/admin/tickets/:id', requirePermission('support'), async (req, res, next) => {
  const t = await one('SELECT t.*, u.email FROM tickets t JOIN users u ON u.id=t.user_id WHERE t.id=$1', [id(req)]);
  if (!t) return next();
  const staff = await supportStaff();
  render(req, res, `Ticket #${t.id}`, html`<p class="crumbs"><a href="/admin/tickets">Tickets</a> / #${t.id}</p>
    <div class="title-row"><h1>${t.subject}</h1>${badge(t.status)}</div><p class="muted">${t.email} · ${t.category}</p>
    <form class="card" method="post" action="/admin/tickets/${t.id}">${csrfField(res)}<div class="three">
      ${field('Assigned to', 'assignee', { value: t.assignee_id || '', options: [['', 'Unassigned'], ...staff.map((s) => [s.id, s.email])] })}
      ${field('Priority', 'priority', { value: t.priority, options: ['low', 'normal', 'high', 'urgent'].map((v) => [v, v]) })}
      ${field('Status', 'status', { value: t.status, options: [['open', 'Open'], ['pending', 'Awaiting customer'], ['closed', 'Closed']] })}</div><button class="btn">Update ticket</button></form>
    ${thread(await ticketMessages(t.id))}
    <form class="card" method="post" action="/admin/tickets/${t.id}/reply">${csrfField(res)}${field('Reply to customer', 'body', { rows: 5, required: true, max: 5000 })}
      <div class="actions left"><button class="btn">Send reply</button><button class="btn ghost" name="close" value="1">Send and close</button></div></form>`);
});

router.post('/admin/tickets/:id', requirePermission('support'), async (req, res, next) => {
  const t = await one('SELECT id FROM tickets WHERE id=$1', [id(req)]);
  if (!t) return next();
  const assignee = (await supportStaff()).find((s) => String(s.id) === req.body.assignee)?.id ?? null;
  const priority = ['low', 'normal', 'high', 'urgent'].includes(req.body.priority) ? req.body.priority : 'normal';
  const status = ['open', 'pending', 'closed'].includes(req.body.status) ? req.body.status : 'open';
  await q('UPDATE tickets SET assignee_id=$1, priority=$2, status=$3, updated_at=now() WHERE id=$4', [assignee, priority, status, t.id]);
  await audit(req, 'ticket.update', `#${t.id} ${status}/${priority}/assignee:${assignee ?? 'none'}`);
  back(res, `/admin/tickets/${t.id}`, 'success', 'Ticket updated.');
});

router.post('/admin/tickets/:id/reply', requirePermission('support'), async (req, res, next) => {
  const t = await one('SELECT id FROM tickets WHERE id=$1', [id(req)]);
  if (!t) return next();
  const body = String(req.body.body || '').trim().slice(0, 5000);
  if (!body) return back(res, `/admin/tickets/${t.id}`, 'error', 'Write a reply first.');
  await q('INSERT INTO ticket_messages (ticket_id, author_id, staff, body) VALUES ($1,$2,true,$3)', [t.id, req.user.id, body]);
  await q('UPDATE tickets SET status=$1, assignee_id=coalesce(assignee_id,$2), updated_at=now() WHERE id=$3', [req.body.close ? 'closed' : 'pending', req.user.id, t.id]);
  await audit(req, req.body.close ? 'ticket.reply_close' : 'ticket.reply', `#${t.id}`);
  back(res, `/admin/tickets/${t.id}`, 'success', 'Reply sent.');
});

router.get('/admin/messages', requirePermission('support'), async (req, res) => {
  const rows = await q("SELECT * FROM contact_messages ORDER BY (status='handled'), id DESC LIMIT 200");
  render(req, res, 'Contact inbox', html`<h1>Contact inbox</h1><p class="muted">Reply by email, then mark the message handled.</p>
    ${rows.length ? rows.map((m) => html`<article class="card"><div class="title-row"><h2>${m.subject}</h2>${badge(m.status)}</div>
      <p class="muted">${CONTACT_TYPES.find((c) => c[0] === m.type)?.[1]} · ${m.name} &lt;${m.email}&gt; · ${dateTime(m.created_at)}</p><p class="pre">${m.message}</p>
      <div class="actions left"><a class="btn sm" href="mailto:${m.email}?subject=${encodeURIComponent(`Re: ${m.subject}`)}">${icon('reply')} Reply by email</a>
      <form method="post" action="/admin/messages/${m.id}">${csrfField(res)}<button class="btn ghost sm">${m.status === 'new' ? 'Mark handled' : 'Reopen'}</button></form></div></article>`) : html`<p class="empty">${icon('inbox')} No messages yet.</p>`}`);
});
router.post('/admin/messages/:id', requirePermission('support'), async (req, res) => {
  await q("UPDATE contact_messages SET status = CASE status WHEN 'new' THEN 'handled' ELSE 'new' END WHERE id=$1", [id(req)]);
  await audit(req, 'contact.status', `message #${id(req)}`);
  res.redirect(303, '/admin/messages');
});

/* ---------- site content ---------- */
const CONTENT = [
  ['hero_headline', 'Homepage headline', 1], ['hero_subtitle', 'Homepage subtitle', 3], ['showcase_title', 'Homepage feature heading', 1], ['showcase_intro', 'Homepage feature introduction', 2],
  ['about_body', 'About Us page', 12], ['system_requirements', 'System requirements', 10], ['install_instructions', 'Installation instructions', 7], ['contact_note', 'Contact page introduction', 2],
  ['privacy_body', 'Privacy Policy', 16], ['terms_body', 'Terms of Service', 16],
];
router.get('/admin/content', requirePermission('content'), async (req, res) => {
  const s = await getSettings();
  render(req, res, 'Site content', html`<h1>Website content</h1><p class="muted">Longer text supports “## Heading”, “- list item”, **bold** and [links](https://…).</p>
    <form class="card" method="post">${csrfField(res)}${CONTENT.map(([k, l, rows]) => field(l, k, { rows: Math.max(rows, 2), value: s[k], required: true, max: 20000 }))}<button class="btn">Save content</button></form>`);
});
router.post('/admin/content', requirePermission('content'), async (req, res) => {
  const current = await getSettings();
  const changed = [];
  for (const [k] of CONTENT) {
    const v = String(req.body[k] ?? '').replace(/\r/g, '').trim().slice(0, 20000);
    if (v && v !== current[k]) { await q('UPDATE settings SET value=$1 WHERE key=$2', [v, k]); changed.push(k); }
  }
  if (changed.length) await audit(req, 'content.update', changed.join(', '));
  back(res, '/admin/content', 'success', changed.length ? 'Content saved and live.' : 'Nothing changed.');
});

/* ---------- list-style content (one editor for all) ---------- */
const published = { name: 'published', label: 'Published', type: 'checkbox' };
const RESOURCES = {
  announcements: { table: 'announcements', title: 'Announcements', one: 'announcement', order: 'created_at DESC', columns: ['title'], note: 'The newest published announcement shows as a banner on every page.',
    fields: [{ name: 'title', label: 'Title', max: 100 }, { name: 'body', label: 'Message', rows: 3, max: 400 }, published] },
  features: { table: 'features', title: 'Features', one: 'feature', order: 'position, id', columns: ['title', 'category', 'position'], note: 'Icons use Lucide names, for example mic, video or shield-check.',
    fields: [{ name: 'title', label: 'Title', max: 80 }, { name: 'summary', label: 'Summary', rows: 3, max: 300 }, { name: 'category', label: 'Category', max: 40 }, { name: 'icon', label: 'Icon name', max: 40 }, { name: 'position', label: 'Order', type: 'number' }, published] },
  releases: { table: 'releases', title: 'Release notes', one: 'release note', order: 'created_at DESC', columns: ['version', 'title'],
    fields: [{ name: 'version', label: 'Version', max: 30 }, { name: 'title', label: 'Title', max: 120 }, { name: 'body', label: 'Notes', rows: 10, max: 10000 }, published] },
  faqs: { table: 'faqs', title: 'FAQs', one: 'FAQ', order: 'position, id', columns: ['question', 'position'],
    fields: [{ name: 'question', label: 'Question', max: 200 }, { name: 'answer', label: 'Answer', rows: 5, max: 2000 }, { name: 'position', label: 'Order', type: 'number' }, published] },
  articles: { table: 'help_articles', title: 'Help articles', one: 'article', order: 'category, title', columns: ['title', 'category'], touch: true,
    fields: [{ name: 'title', label: 'Title', max: 150 }, { name: 'slug', label: 'URL slug', max: 150 }, { name: 'category', label: 'Category', options: HELP_CATEGORIES.map((c) => [c[0], c[1]]) }, { name: 'body', label: 'Article', rows: 14, max: 20000 }, published] },
};

const resourceForm = (res, key, r, row = {}) => html`<form class="card" method="post" action="/admin/${key}${row.id ? `/${row.id}` : ''}">${csrfField(res)}
  ${r.fields.map((f) => f.type === 'checkbox'
    ? html`<label class="check"><input type="checkbox" name="${f.name}" ${row[f.name] ?? true ? 'checked' : ''}> ${f.label}</label>`
    : field(f.label, f.name, { rows: f.rows, max: f.max, options: f.options, type: f.type, value: row[f.name] ?? (f.type === 'number' ? 0 : ''), required: f.name !== 'slug', hint: f.name === 'slug' ? 'Leave blank to create it from the title' : undefined }))}
  <button class="btn">${row.id ? 'Save changes' : `Create ${r.one}`}</button></form>`;

for (const [key, r] of Object.entries(RESOURCES)) {
  const guard = requirePermission('content');
  router.get(`/admin/${key}`, guard, async (req, res) => {
    const rows = await q(`SELECT * FROM ${r.table} ORDER BY ${r.order} LIMIT 500`);
    render(req, res, r.title, html`<div class="title-row"><h1>${r.title}</h1><a class="btn" href="/admin/${key}/new">${icon('plus')} New ${r.one}</a></div>
      ${r.note ? html`<p class="muted">${r.note}</p>` : ''}
      ${table([...r.columns.map((c) => c[0].toUpperCase() + c.slice(1)), 'State', 'Actions'], rows.map((row) => [...r.columns.map((c) => row[c]), badge(row.published ? 'published' : 'draft'),
        html`<div class="actions left tight"><a class="btn ghost sm" href="/admin/${key}/${row.id}">Edit</a><form method="post" action="/admin/${key}/${row.id}/delete" data-confirm="Delete this ${r.one}? This cannot be undone.">${csrfField(res)}<button class="btn danger sm">Delete</button></form></div>`]), `No ${r.title.toLowerCase()} yet.`)}`);
  });
  router.get(`/admin/${key}/new`, guard, (req, res) => render(req, res, `New ${r.one}`, html`<p class="crumbs"><a href="/admin/${key}">${r.title}</a> / New</p><h1>New ${r.one}</h1>${resourceForm(res, key, r)}`));
  router.get(`/admin/${key}/:id`, guard, async (req, res, next) => {
    const row = await one(`SELECT * FROM ${r.table} WHERE id=$1`, [id(req)]);
    if (!row) return next();
    render(req, res, `Edit ${r.one}`, html`<p class="crumbs"><a href="/admin/${key}">${r.title}</a> / Edit</p><h1>Edit ${r.one}</h1>${resourceForm(res, key, r, row)}`);
  });
  const save = async (req, res, next) => {
    const values = {};
    for (const f of r.fields) {
      if (f.type === 'checkbox') values[f.name] = !!req.body[f.name];
      else if (f.type === 'number') values[f.name] = Math.max(-9999, Math.min(9999, Number.parseInt(req.body[f.name], 10) || 0));
      else values[f.name] = String(req.body[f.name] ?? '').replace(/\r/g, '').trim().slice(0, f.max || 200);
    }
    if ('slug' in values) values.slug = (values.slug || values.title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (values.category !== undefined && key === 'articles' && !HELP_CATEGORIES.some((c) => c[0] === values.category)) values.category = 'troubleshooting';
    const form = req.params.id ? `/admin/${key}/${id(req)}` : `/admin/${key}/new`;
    if (r.fields.some((f) => f.type !== 'checkbox' && f.type !== 'number' && !values[f.name])) return back(res, form, 'error', 'Please fill in every field.');
    const cols = Object.keys(values);
    try {
      if (req.params.id) {
        const row = await one(`UPDATE ${r.table} SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(', ')}${r.touch ? ', updated_at=now()' : ''} WHERE id=$${cols.length + 1} RETURNING id`, [...Object.values(values), id(req)]);
        if (!row) return next();
      } else await q(`INSERT INTO ${r.table} (${cols.join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')})`, Object.values(values));
    } catch (e) {
      if (e.code !== '23505') throw e;
      return back(res, form, 'error', 'That URL slug is already used.');
    }
    await audit(req, `${key}.${req.params.id ? 'update' : 'create'}`, values.title || values.question || values.version);
    back(res, `/admin/${key}`, 'success', `Saved ${r.one}.`);
  };
  router.post(`/admin/${key}`, guard, save);
  router.post(`/admin/${key}/:id`, guard, save);
  router.post(`/admin/${key}/:id/delete`, guard, async (req, res) => {
    const row = await one(`DELETE FROM ${r.table} WHERE id=$1 RETURNING *`, [id(req)]);
    if (row) await audit(req, `${key}.delete`, row.title || row.question || row.version);
    back(res, `/admin/${key}`, 'success', `Deleted ${r.one}.`);
  });
}

/* ---------- installers ---------- */
export const MAX_INSTALLER = Number(process.env.MAX_INSTALLER_MB || 500) * 1024 * 1024;
const cleanVersion = (v) => { const s = String(v || '').trim(); return /^[0-9A-Za-z.\-+ ]{1,30}$/.test(s) ? s : null; };

router.get('/admin/installers', requirePermission('content'), async (req, res) => {
  const rows = await q('SELECT * FROM downloads ORDER BY created_at DESC');
  render(req, res, 'Installers', html`<h1>Installers and download links</h1><p class="muted">The newest published entry is offered on the Download page. Nothing is offered until you publish one.</p>
    ${table(['Version', 'Source', 'Downloads', 'State', 'Actions'], rows.map((d) => [d.version, d.external_url ? html`<a href="${d.external_url}" rel="noopener">External link</a>` : `${d.file_name} (${bytes(d.size)})`, d.download_count, badge(d.published ? 'published' : 'draft'),
      html`<div class="actions left tight"><form method="post" action="/admin/installers/${d.id}/publish">${csrfField(res)}<button class="btn sm ${d.published ? 'ghost' : ''}">${d.published ? 'Unpublish' : 'Publish'}</button></form>
        <form method="post" action="/admin/installers/${d.id}/delete" data-confirm="Delete this installer?">${csrfField(res)}<button class="btn danger sm">Delete</button></form></div>`]), 'No installers yet.')}
    ${process.env.VERCEL ? html`<p class="notice">${icon('info')} <span>Direct uploads are not available on Vercel, which limits requests to 4.5 MB. Host the installer (for example on Vercel Blob or GitHub Releases) and add its URL below.</span></p>` : html`<form class="card" method="post" action="/admin/installers/upload" enctype="multipart/form-data">${csrfField(res)}<h2>Upload an installer</h2>
      ${field('Version', 'version', { required: true, max: 30, placeholder: '1.0.0' })}
      <div class="field"><label for="file">Windows x64 installer (.exe, .msi or .msix, up to ${MAX_INSTALLER / 1048576} MB)</label><input id="file" name="file" type="file" accept=".exe,.msi,.msix" required></div>
      <button class="btn" data-busy="Uploading…">${icon('upload')} Upload as draft</button></form>`}
    <form class="card" method="post" action="/admin/installers/link">${csrfField(res)}<h2>Or use a download URL</h2>
      <div class="two">${field('Version', 'version', { required: true, max: 30, placeholder: '1.0.0' })}${field('HTTPS URL of the installer', 'url', { type: 'url', required: true, max: 500 })}</div><button class="btn">Add link as draft</button></form>`);
});

router.post('/admin/installers/link', requirePermission('content'), async (req, res) => {
  const version = cleanVersion(req.body.version);
  let url = null;
  try { const u = new URL(req.body.url); if (u.protocol === 'https:') url = u.href; } catch { /* invalid */ }
  if (!version || !url) return back(res, '/admin/installers', 'error', 'Enter a version and a valid https:// URL.');
  await q('INSERT INTO downloads (version, external_url) VALUES ($1,$2)', [version, url]);
  await audit(req, 'installer.link', `${version} ${url}`);
  back(res, '/admin/installers', 'success', 'Link added as a draft. Test it, then publish.');
});

// multipart body is streamed into Postgres so the installer survives redeploys without a disk
router.post('/admin/installers/upload', requirePermission('content'), async (req, res, next) => {
  if (process.env.VERCEL) return back(res, '/admin/installers', 'error', 'Uploads are not available on Vercel. Add a download URL instead.');
  const cookie = parseCookies(req).sn_csrf || '';
  const fields = {};
  const client = await pool.connect();
  let released = false;
  const release = () => { if (!released) { released = true; client.release(); } };
  try {
    await client.query('BEGIN');
    const result = await new Promise((resolve, reject) => {
      const bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: MAX_INSTALLER, fields: 5 } });
      let work = null;
      bb.on('field', (name, value) => { fields[name] = value; });
      bb.on('file', (_name, stream, info) => {
        work = (async () => {
          const fail = (msg) => { stream.resume(); return { error: msg }; };
          if (!fields._csrf || !safeEqual(fields._csrf, cookie)) return fail('Your session expired. Reload and try again.');
          const version = cleanVersion(fields.version);
          const name = info.filename.replace(/[^A-Za-z0-9._-]+/g, '-').slice(-100);
          if (!version) return fail('Enter a version before choosing the file.');
          if (!/\.(exe|msi|msix)$/i.test(name)) return fail('Only .exe, .msi or .msix installers are accepted.');
          const { rows } = await client.query('INSERT INTO downloads (version, file_name) VALUES ($1,$2) RETURNING id', [version, name]);
          const hash = createHash('sha256');
          let size = 0, seq = 0, pending = [], pendingSize = 0, head = null;
          const flush = async () => {
            if (!pendingSize) return;
            await client.query('INSERT INTO download_chunks VALUES ($1,$2,$3)', [rows[0].id, seq++, Buffer.concat(pending)]);
            pending = []; pendingSize = 0;
          };
          for await (const chunk of stream) {
            head ||= chunk;
            hash.update(chunk); size += chunk.length; pending.push(chunk); pendingSize += chunk.length;
            if (pendingSize >= 1024 * 1024) await flush();
          }
          await flush();
          if (stream.truncated) return { error: `The file is larger than ${MAX_INSTALLER / 1048576} MB.` };
          // .exe starts "MZ"; .msi is a compound document; .msix is a zip
          const magic = head?.subarray(0, 2).toString('hex');
          const expected = { exe: '4d5a', msi: 'd0cf', msix: '504b' }[name.split('.').pop().toLowerCase()];
          if (magic !== expected) return { error: 'That file does not look like a Windows installer.' };
          await client.query('UPDATE downloads SET size=$1, sha256=$2 WHERE id=$3', [size, hash.digest('hex'), rows[0].id]);
          return { version, name };
        })();
        work.catch((e) => { stream.resume(); reject(e); });
      });
      bb.on('close', () => (work ? work.then(resolve, reject) : resolve({ error: 'Choose a file to upload.' })));
      bb.on('error', reject);
      req.on('aborted', () => reject(new Error('Upload was interrupted.')));
      req.pipe(bb);
    });
    await client.query(result.error ? 'ROLLBACK' : 'COMMIT');
    release();
    if (result.error) return back(res, '/admin/installers', 'error', result.error);
    await audit(req, 'installer.upload', `${result.version} ${result.name}`);
    back(res, '/admin/installers', 'success', 'Installer uploaded as a draft. Publish it when ready.');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    release();
    next(e);
  }
});

router.post('/admin/installers/:id/publish', requirePermission('content'), async (req, res) => {
  const d = await one('UPDATE downloads SET published = NOT published WHERE id=$1 RETURNING version, published', [id(req)]);
  if (d) await audit(req, d.published ? 'installer.publish' : 'installer.unpublish', d.version);
  back(res, '/admin/installers', 'success', d?.published ? 'Published.' : 'Unpublished.');
});
router.post('/admin/installers/:id/delete', requirePermission('content'), async (req, res) => {
  const d = await one('DELETE FROM downloads WHERE id=$1 RETURNING version', [id(req)]);
  if (d) await audit(req, 'installer.delete', d.version);
  back(res, '/admin/installers', 'success', 'Installer deleted.');
});
