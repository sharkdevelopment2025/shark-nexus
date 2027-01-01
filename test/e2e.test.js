// End-to-end run of the real app against a throwaway database.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import pg from 'pg';

const ADMIN_URL = process.env.TEST_DATABASE_ADMIN_URL || 'postgres://postgres:local@127.0.0.1:5432/postgres';
const admin = new pg.Client({ connectionString: ADMIN_URL });
await admin.connect();
await admin.query('DROP DATABASE IF EXISTS shark_test WITH (FORCE)');
await admin.query('CREATE DATABASE shark_test');
await admin.end();

/* fake Shark Nexus app server */
const app = { user: null, challenge: '', revoked: false, deleted: 0 };
const fakeApp = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const send = (o, code = 200) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  const path = req.url.split('?')[0];
  if (path === '/api/connect/check') return send({ ok: true });
  if (path === '/api/connect/token') {
    const b = JSON.parse(body);
    const ok = b.code === 'good' && b.redirect === 'http://127.0.0.1:18099/auth/nexus/callback' && createHash('sha256').update(b.verifier).digest('base64url') === app.challenge;
    return ok ? send({ token: 'link-token', user: app.user }) : send({ message: 'expired' }, 400);
  }
  if (path === '/api/connect/me' && req.headers.authorization === 'Website link-token') {
    if (app.revoked) return send({ message: 'removed' }, 401);
    if (req.method === 'DELETE') app.deleted++;
    return send(req.method === 'DELETE' ? { ok: true } : app.user);
  }
  send({ message: 'no' }, 404);
});
await new Promise((r) => fakeApp.listen(0, '127.0.0.1', r));
const APP = `http://127.0.0.1:${fakeApp.address().port}`;

Object.assign(process.env, {
  NEXUS_APP_URL: APP,
  DATABASE_URL: ADMIN_URL.replace(/\/[^/]*$/, '/shark_test'), PORT: '18099', ADMIN_SETUP_CODE: 'setup-code-for-tests', PREVIEW_COOKIES: '',
});
const { server } = await import('../src/server.js');
const { pool, q, one } = await import('../src/db.js');
const { syncLinks } = await import('../src/lib/nexus.js');
const BASE = 'http://127.0.0.1:18099';
after(async () => { server.closeAllConnections(); server.close(); fakeApp.closeAllConnections(); fakeApp.close(); await pool.end(); });

function browser() {
  const jar = {};
  const call = async (path, { method = 'GET', form, body, headers = {} } = {}) => {
    const res = await fetch(BASE + path, { method: form || body ? 'POST' : method, redirect: 'manual',
      headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...headers },
      body: form ? new URLSearchParams({ _csrf: jar.sn_csrf, ...form }) : body });
    for (const c of res.headers.getSetCookie()) {
      const [k, v] = c.split(';')[0].split('=');
      if (v) jar[k] = v; else delete jar[k];
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return { status: res.status, location: res.headers.get('location'), text: buf.toString(), buf };
  };
  call.jar = jar;
  call.post = (path, form = {}) => call(path, { form });
  return call;
}

const owner = browser(), user = browser(), anon = browser();
const PASSWORD = 'correct-horse-battery';
let userId, ticketId;

test('every public page renders', async () => {
  for (const p of ['/', '/features', '/download', '/about', '/communities', '/services', '/help', '/help?q=password', '/contact', '/login', '/register', '/privacy', '/terms', '/sitemap.xml', '/robots.txt', '/site.webmanifest', '/health']) {
    assert.equal((await anon(p)).status, 200, p);
  }
  for (const p of ['/nope', '/help/nope', '/download/windows/1']) assert.equal((await anon(p)).status, 404, p);
  assert.doesNotMatch((await anon('/download')).text, /href="\/download\/windows/);
});

test('owner setup happens once and needs the code', async () => {
  await owner('/admin-setup');
  await owner.post('/admin-setup', { code: 'wrong', username: 'boss', email: 'boss@example.com', password: PASSWORD });
  assert.equal((await one('SELECT count(*)::int n FROM users')).n, 0);
  const ok = await owner.post('/admin-setup', { code: 'setup-code-for-tests', username: 'boss', email: 'boss@example.com', password: PASSWORD });
  assert.equal(ok.location, '/admin');
  assert.equal((await anon('/admin-setup')).status, 404);
});

test('register, login and CSRF protection', async () => {
  await user('/register');
  assert.equal((await user('/register', { form: { _csrf: 'forged', username: 'nova', email: 'nova@example.com', password: PASSWORD, terms: 'on' } })).status, 403);
  assert.equal((await user.post('/register', { username: 'nova', email: 'Nova@Example.com', password: PASSWORD, terms: 'on' })).location, '/dashboard');
  userId = (await one("SELECT id FROM users WHERE email='nova@example.com'")).id;
  assert.equal((await user('/dashboard')).status, 200);
  await user.post('/logout');
  assert.equal((await user('/dashboard')).status, 303);
  await user('/login');
  assert.match((await user.post('/login', { email: 'nova@example.com', password: 'nope-nope-nope' })).location, /^\/login/);
  assert.equal((await user.post('/login', { email: 'nova@example.com', password: PASSWORD, next: '//evil.example' })).location, '/dashboard');
});

test('admin pages are enforced on the server', async () => {
  const pages = ['/admin', '/admin/users', '/admin/codes', '/admin/tickets', '/admin/messages', '/admin/content', '/admin/announcements', '/admin/features', '/admin/services', '/admin/installers', '/admin/releases', '/admin/faqs', '/admin/articles', '/admin/admins', '/admin/audit'];
  for (const p of pages) {
    assert.equal((await user(p)).status, 403, p);
    assert.equal((await anon(p)).status, 303, p);
    assert.equal((await owner(p)).status, 200, p);
  }
  assert.equal((await user.post(`/admin/users/${userId}/status`, { status: 'active' })).status, 403);
  assert.equal((await user.post('/admin/admins', { email: 'nova@example.com', perm_users: 'on' })).status, 403);
});

test('a limited administrator only gets their sections', async () => {
  await owner.post('/admin/admins', { email: 'nova@example.com', perm_support: 'on' });
  assert.equal((await user('/admin/tickets')).status, 200);
  assert.equal((await user('/admin/users')).status, 403);
  assert.equal((await user('/admin/codes')).status, 403);
  await owner.post('/admin/admins', { email: 'nova@example.com', remove: '1' });
  assert.equal((await user('/admin')).status, 403);
});

test('profile, password and account pages', async () => {
  await user.post('/account/profile', { username: 'nova', display_name: '<script>x</script>', accent: 'cyan', bio: 'hi' });
  const dash = (await user('/dashboard')).text;
  assert.ok(dash.includes('&lt;script&gt;') && !dash.includes('<script>x'));
  await user.post('/account/password', { password: PASSWORD, new_password: 'another-long-password' });
  assert.ok((await one('SELECT password_hash FROM users WHERE id=$1', [userId])).password_hash);
  await user.post('/account/email', { email: 'nova2@example.com', password: 'another-long-password' });
  assert.ok(await one("SELECT 1 FROM users WHERE email='nova2@example.com'"));
  for (const p of ['/account/settings', '/account/security', '/account/redeem', '/account/downloads', '/account/tickets', '/account/tickets/new']) assert.equal((await user(p)).status, 200, p);
});

test('tickets: open, reply, assign, close', async () => {
  const made = await user.post('/account/tickets', { category: 'billing', subject: 'Help me', body: 'Something broke' });
  ticketId = Number(made.location.split('/').pop());
  const ownerId = (await one("SELECT id FROM users WHERE email='boss@example.com'")).id;
  await owner.post(`/admin/tickets/${ticketId}`, { assignee: String(ownerId), priority: 'urgent', status: 'open' });
  await owner.post(`/admin/tickets/${ticketId}/reply`, { body: 'We are on it' });
  assert.match((await user(`/account/tickets/${ticketId}`)).text, /We are on it/);
  await user.post(`/account/tickets/${ticketId}/reply`, { body: 'Thanks' });
  await owner.post(`/admin/tickets/${ticketId}`, { assignee: String(ownerId), priority: 'low', status: 'closed' });
  const t = await one('SELECT * FROM tickets WHERE id=$1', [ticketId]);
  assert.deepEqual([t.status, t.priority, t.assignee_id], ['closed', 'low', ownerId]);
  const other = browser();
  await other('/register');
  await other.post('/register', { username: 'rook', email: 'rook@example.com', password: PASSWORD, terms: 'on' });
  assert.equal((await other(`/account/tickets/${ticketId}`)).status, 404);
});

test('contact forms store every enquiry type', async () => {
  await anon('/contact');
  for (const type of ['general', 'technical', 'billing', 'business', 'partnerships']) await anon.post('/contact', { type, name: 'A', email: 'a@example.com', subject: type, message: 'A long enough message' });
  assert.equal((await one('SELECT count(*)::int n FROM contact_messages')).n, 5);
  const m = await one('SELECT id FROM contact_messages LIMIT 1');
  await owner.post(`/admin/messages/${m.id}`);
  assert.equal((await one('SELECT status FROM contact_messages WHERE id=$1', [m.id])).status, 'handled');
});

test('content editing shows up on the public site', async () => {
  await owner.post('/admin/content', { hero_headline: 'NEW HEADLINE. TODAY.' });
  assert.match((await anon('/')).text, /NEW HEADLINE/);
  await owner.post('/admin/announcements', { title: 'Big news', body: 'Beta soon', published: 'on' });
  assert.match((await anon('/about')).text, /Big news/);
  await owner.post('/admin/releases', { version: '1.0.0', title: 'First', body: '- one', published: 'on' });
  assert.match((await anon('/download')).text, /v1\.0\.0/);
  await owner.post('/admin/faqs', { question: 'Why sharks?', answer: 'Because', position: '9', published: 'on' });
  assert.match((await anon('/help')).text, /Why sharks\?/);
  await owner.post('/admin/features', { title: 'Sonar', summary: 'Ping', category: 'Messaging', icon: '../../etc', position: '99', published: 'on' });
  assert.match((await anon('/features')).text, /Sonar/);
  await owner.post('/admin/articles', { title: 'Sonar setup', slug: '', category: 'messaging', body: 'Steps', published: 'on' });
  assert.equal((await anon('/help/sonar-setup')).status, 200);
  const a = await one("SELECT id FROM help_articles WHERE slug='sonar-setup'");
  await owner.post(`/admin/articles/${a.id}`, { title: 'Sonar guide', slug: 'sonar-setup', category: 'messaging', body: 'More', published: 'on' });
  assert.match((await anon('/help/sonar-setup')).text, /Sonar guide/);
  await owner.post(`/admin/articles/${a.id}/delete`);
  assert.equal((await anon('/help/sonar-setup')).status, 404);
});

test('installer upload, publish and download', async () => {
  const upload = (who, bytes, name, csrf = who.jar.sn_csrf) => {
    const form = new FormData();
    form.append('_csrf', csrf); form.append('version', '1.0.0'); form.append('file', new Blob([bytes]), name);
    return who('/admin/installers/upload', { body: form });
  };
  const exe = Buffer.concat([Buffer.from('MZ'), randomBytes(3 * 1024 * 1024 + 123)]);
  assert.equal((await upload(user, exe, 'setup.exe')).status, 403);
  await upload(owner, exe, 'setup.exe', 'forged');
  await upload(owner, Buffer.from('not an exe'), 'setup.exe');
  await upload(owner, exe, 'setup.zip');
  assert.equal((await one('SELECT count(*)::int n FROM downloads')).n, 0);
  await upload(owner, exe, 'Shark Nexus setup.exe');
  const d = await one('SELECT * FROM downloads');
  assert.equal(d.sha256, createHash('sha256').update(exe).digest('hex'));
  assert.equal((await anon(`/download/windows/${d.id}`)).status, 404, 'drafts are private');
  await owner.post(`/admin/installers/${d.id}/publish`);
  const got = await anon(`/download/windows/${d.id}`);
  assert.ok(got.buf.equals(exe));
  assert.match((await anon('/download')).text, new RegExp(`/download/windows/${d.id}`));
});

test('no subscriptions or payments anywhere', async () => {
  for (const p of ['/', '/features', '/about', '/help', '/privacy', '/terms', '/contact']) {
    assert.doesNotMatch((await anon(p)).text, /subscription|£|paid plan|stripe|billing/i, p);
  }
  assert.doesNotMatch((await user('/dashboard')).text, /subscription|payment/i);
  assert.doesNotMatch((await user('/account/plan')).text, /<form[^>]*(billing|checkout)|£/i, 'the plan page only shows what is in the app');
  assert.equal((await user('/account/subscription')).location, '/account/plan');
  assert.equal((await anon('/pricing')).location, '/');
  for (const p of ['/admin/subscriptions', '/admin/payments', '/admin/pricing']) assert.equal((await owner(p)).status, 404, p);
});

test('redeem codes: create, redeem once, limits and disabling', async () => {
  const member = browser();
  await member('/register');
  await member.post('/register', { username: 'gifted', email: 'gifted@example.com', password: PASSWORD, terms: 'on' });
  assert.equal((await member.post('/admin/codes', { plan: 'pro', days: '30', quantity: '1', max_uses: '1' })).status, 403);
  await owner.post('/admin/codes', { plan: 'pro', days: '30', quantity: '3', max_uses: '1' });
  await owner.post('/admin/codes', { plan: 'pro', days: '10', quantity: '1', max_uses: '5', code: 'launch-2027' });
  await owner.post('/admin/codes', { plan: 'free', days: '10', quantity: '1', max_uses: '1' });
  const codes = await q('SELECT * FROM redeem_codes ORDER BY id');
  assert.equal(codes.length, 4);
  assert.match(codes[0].code, /^SNX-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  const redeem = async (who, code) => { await who.post('/account/redeem', { code }); return (await who('/account/redeem')).text; };
  assert.match(await redeem(member, ` ${codes[0].code.toLowerCase()} `), /Active from your code/);
  await redeem(member, codes[0].code);
  await redeem(member, 'LAUNCH-2027');
  await redeem(member, 'NOT-A-CODE');
  const mine = () => one("SELECT count(*)::int n, round(extract(epoch FROM max(ends_at) - now()) / 86400)::int days FROM redemptions r JOIN users u ON u.id=r.user_id WHERE u.email='gifted@example.com'");
  assert.deepEqual(await mine(), { n: 2, days: 40 });
  const other = browser();
  await other('/register');
  await other.post('/register', { username: 'late', email: 'late@example.com', password: PASSWORD, terms: 'on' });
  await redeem(other, codes[0].code);
  await owner.post(`/admin/codes/${codes[1].id}/toggle`);
  await redeem(other, codes[1].code);
  assert.equal((await one("SELECT count(*)::int n FROM redemptions r JOIN users u ON u.id=r.user_id WHERE u.email='late@example.com'")).n, 0);
  assert.match((await member('/dashboard')).text, /Code access until/);
  assert.match((await owner('/admin/codes')).text, /gifted@example\.com/);
  assert.match((await owner('/admin')).text, /Nexus Pro users/);
  assert.equal((await owner('/admin/users')).status, 200);
});

test('log in with Shark Nexus: new account, existing account, linking and unlinking', async () => {
  const person = { id: 'NX1', username: 'app.fan', displayName: 'App <Fan>', email: 'App.Fan@example.com', avatar: `${APP}/files/A/image`, proUntil: '2099-01-01T00:00:00Z', badges: [{ name: 'Staff', colour: 'red;x' }] };
  const start = async (who, next = '') => { const r = await who(`/auth/nexus?next=${next}`); const u = new URL(r.location); assert.equal(u.origin, APP); return u.searchParams; };
  const finish = (who, p, over = {}) => { app.user = over.user || person; app.challenge = p.get('challenge'); return who(`/auth/nexus/callback?code=good&state=${over.state || p.get('state')}`); };

  const fan = browser();
  assert.match((await fan('/login')).text, /Log in with Shark Nexus/);
  assert.equal((await finish(fan, await start(fan), { state: 'forged' })).location, '/login');
  assert.equal((await one("SELECT count(*)::int n FROM nexus_links")).n, 0, 'a forged state is refused');
  const cancelled = await start(fan);
  assert.equal((await fan(`/auth/nexus/callback?error=cancelled&state=${cancelled.get('state')}`)).location, '/login');
  assert.equal((await finish(fan, await start(fan, '%2Faccount%2Fdownloads'))).location, '/account/downloads');
  const made = await one("SELECT u.id, u.password_set, p.username FROM users u JOIN profiles p ON p.user_id=u.id WHERE email='app.fan@example.com'");
  assert.deepEqual([made.username, made.password_set], ['app_fan', false]);
  const page = (await fan('/account/connections')).text;
  assert.ok(page.includes('App &lt;Fan&gt;') && page.includes('Pro until') && !page.includes('red;x'));

  await fan.post('/account/connections/unlink');
  assert.equal((await one('SELECT count(*)::int n FROM nexus_links')).n, 1, 'cannot lock themselves out');
  await fan.post('/account/password', { new_password: PASSWORD });
  assert.equal((await one('SELECT password_set FROM users WHERE id=$1', [made.id])).password_set, true);
  await fan.post('/account/password', { password: 'wrong-wrong-wrong', new_password: 'hijacked-password' });
  await fan.post('/logout');
  await fan('/login');
  assert.equal((await fan.post('/login', { email: 'app.fan@example.com', password: PASSWORD })).location, '/dashboard');

  const again = browser();
  assert.equal((await finish(again, await start(again))).location, '/dashboard');
  assert.equal((await one("SELECT count(*)::int n FROM users WHERE email='app.fan@example.com'")).n, 1);

  // the same email on both sides is not enough: the website account has to be logged in to first
  const gifted = { ...person, id: 'NX2', username: 'gifted', email: 'gifted@example.com' };
  const thief = browser();
  assert.match((await finish(thief, await start(thief), { user: gifted })).location, /^\/login\?next=/);
  assert.equal((await thief('/dashboard')).status, 303);
  await thief('/login');
  await thief.post('/login', { email: 'gifted@example.com', password: PASSWORD });
  assert.equal((await finish(thief, await start(thief), { user: person })).location, '/account/connections');
  assert.equal((await one("SELECT count(*)::int n FROM nexus_links WHERE nexus_id='NX1' AND user_id=$1", [made.id])).n, 1, 'an account linked elsewhere stays put');
  await finish(thief, await start(thief), { user: gifted });
  assert.match((await thief('/account/connections')).text, /@gifted/);

  // Pro and boosts from the app become this website's plan
  assert.match((await fan('/dashboard')).text, /Nexus Pro[\s\S]*From the app/);
  const until = '2098-05-06T12:00:00Z';
  app.user = { ...person, proUntil: until, subscription: { pro: { paid: true, renews: true, until }, boosts: { count: 7, renews: false, until } } };
  await q("UPDATE nexus_links SET synced_at=now() - interval '1 hour' WHERE nexus_id='NX1'");
  const plan = (await fan('/account/plan')).text;
  assert.match(plan, /Renews 6 May 2098/);
  assert.match(plan, /7, ends 6 May 2098/);
  assert.match((await owner(`/admin/users/${made.id}`)).text, /Paid, renews 6 May 2098/);
  assert.match((await owner('/admin/users?q=app.fan')).text, /<td data-label="Plan">pro/);
  app.user = { ...person, proUntil: null, subscription: { pro: null, boosts: null } };
  await q("UPDATE nexus_links SET synced_at=now() - interval '2 hours' WHERE nexus_id='NX1'");
  await syncLinks();
  assert.match((await fan('/dashboard')).text, /<b>Free<\/b>/, 'ends here when it ends in the app');
  app.user = gifted;

  // turned off inside the app: the profile goes, but logging in again still finds the account
  app.revoked = true;
  await q("UPDATE nexus_links SET synced_at=now() - interval '1 hour'");
  assert.match((await thief('/account/connections')).text, /Reconnect/);
  app.revoked = false;
  await finish(thief, await start(thief), { user: gifted });
  await thief.post('/account/connections/unlink');
  assert.equal((await one("SELECT count(*)::int n FROM nexus_links WHERE nexus_id='NX2'")).n, 0);
  assert.equal(app.deleted, 1);

  await owner.post(`/admin/users/${made.id}/status`, { status: 'suspended' });
  const out = browser();
  assert.equal((await finish(out, await start(out))).location, '/login');
});

test('suspend, reinstate and admin reset link', async () => {
  await owner.post(`/admin/users/${userId}/status`, { status: 'suspended' });
  assert.equal((await user('/dashboard')).status, 303);
  await user('/login');
  assert.match((await user.post('/login', { email: 'nova2@example.com', password: 'another-long-password' })).location, /^\/login/);
  await owner.post(`/admin/users/${userId}/status`, { status: 'active' });
  const page = await owner.post(`/admin/users/${userId}/reset`);
  const link = page.text.match(/\/reset\/([\w-]+)/)[0];
  await user(link);
  assert.equal((await user.post(link, { password: 'brand-new-password' })).location, '/login');
  assert.equal((await user(link)).status, 404);
  assert.equal((await user.post('/login', { email: 'nova2@example.com', password: 'brand-new-password' })).location, '/dashboard');
  assert.ok((await q("SELECT 1 FROM audit_logs WHERE action='user.suspend'")).length);
  assert.match((await owner('/admin/audit')).text, /user\.suspend/);
});


test('services page and the Join our Discord button', async () => {
  // on by default, empty to start
  assert.equal((await anon('/services')).status, 200);
  assert.match((await anon('/')).text, /href="\/services"/, 'the menu links to the page while it is enabled');

  // only a content admin can manage it
  assert.equal((await user.post('/admin/services', { name: 'x', price: '£1' })).status, 403);

  // add a service and it shows publicly
  await owner.post('/admin/services', { name: 'Coaching', price: '£10', summary: 'One hour, one-to-one', position: '1', published: 'on' });
  await owner.post('/admin/services', { name: 'Hidden one', price: '£99' }); // unpublished (no checkbox)
  const pub = (await anon('/services')).text;
  assert.match(pub, /Coaching/);
  assert.match(pub, /£10/);
  assert.doesNotMatch(pub, /Hidden one/, 'drafts stay private');

  // a bad Discord link is refused and nothing changes
  await owner.post('/admin/services/settings', { enabled: 'on', title: 'Our Services', intro: 'What we offer', discord: 'javascript:alert(1)' });
  assert.doesNotMatch((await anon('/')).text, /Join our Discord/);

  // a valid https invite shows the button site-wide and on the page
  await owner.post('/admin/services/settings', { enabled: 'on', title: 'Our Services', intro: 'What we offer', discord: 'https://discord.gg/example' });
  assert.match((await anon('/')).text, /discord\.gg\/example/, 'the button appears in the header/footer');
  assert.match((await anon('/services')).text, /Join our Discord/);
  assert.match((await anon('/services')).text, /What we offer/);

  // turning it off hides the page and the menu link
  await owner.post('/admin/services/settings', { enabled: '', title: 'Our Services', intro: '', discord: 'https://discord.gg/example' });
  assert.equal((await anon('/services')).status, 404);
  assert.doesNotMatch((await anon('/')).text, /href="\/services"/);
  // the Discord button is independent of the page toggle
  assert.match((await anon('/')).text, /discord\.gg\/example/);

  // edit and delete a service
  const svc = await one("SELECT id FROM services WHERE name='Coaching'");
  await owner.post(`/admin/services/${svc.id}`, { name: 'Coaching (1 hour)', price: '£12', summary: 'Updated', position: '1', published: 'on' });
  await owner.post('/admin/services/settings', { enabled: 'on', title: 'Our Services', intro: '', discord: '' });
  assert.match((await anon('/services')).text, /Coaching \(1 hour\)/);
  assert.doesNotMatch((await anon('/')).text, /Join our Discord/, 'clearing the link removes the button');
  await owner.post(`/admin/services/${svc.id}/delete`);
  assert.doesNotMatch((await anon('/services')).text, /Coaching/);
  assert.ok((await q("SELECT 1 FROM audit_logs WHERE action='services.settings'")).length);
});
