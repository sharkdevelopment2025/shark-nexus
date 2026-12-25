import { Router } from 'express';
import { q, one, pool } from '../db.js';
import { html, raw, icon, money, date, bytes } from '../lib/html.js';
import { page, pageHead, prose, field, csrfField, baseUrl } from '../views/layout.js';
import { chatMock, voiceMock, videoMock, modMock, themeMock } from '../views/mockups.js';
import { rateLimit } from '../lib/auth.js';

const DOWNLOAD_URL = 'https://app.sharknexus.co.uk/download';
const ANDROID_URL = `${DOWNLOAD_URL}/android`;
const IOS_URL = `${DOWNLOAD_URL}/ios`;

const mobileButtons = () => html`<a class="btn ghost" href="${ANDROID_URL}">${icon('smartphone')} Download Android APK</a><a class="btn ghost" href="${IOS_URL}">${icon('smartphone')} Download for iPhone</a>`;

export const router = Router();

export const getSettings = async () => Object.fromEntries((await q('SELECT key, value FROM settings')).map((r) => [r.key, r.value]));
export const getPlans = () => q('SELECT * FROM plans ORDER BY position');
export const latestDownload = () => one(`SELECT * FROM downloads WHERE published AND (external_url IS NOT NULL OR file_name IS NOT NULL) ORDER BY created_at DESC LIMIT 1`);

export const HELP_CATEGORIES = [
  ['accounts', 'Accounts', 'circle-user-round'], ['downloads', 'Downloads', 'download'], ['messaging', 'Messaging', 'message-square'],
  ['communities', 'Communities', 'users-round'], ['voice-video', 'Voice & video', 'headphones'], ['subscriptions', 'Subscriptions', 'gem'],
  ['billing', 'Billing', 'credit-card'], ['troubleshooting', 'Troubleshooting', 'wrench'],
];
export const CONTACT_TYPES = [['general', 'General enquiry'], ['technical', 'Technical support'], ['billing', 'Billing'], ['business', 'Business enquiry'], ['partnerships', 'Partnerships']];

export function planCards(req, res, plans) {
  const paid = (p) => p.monthly_pence > 0;
  return html`<div class="pricing">
    <fieldset class="cycle"><legend class="sr">Billing period</legend>
      <label><input type="radio" name="cycle" value="month" checked> Monthly</label>
      <label><input type="radio" name="cycle" value="year"> Annual</label>
    </fieldset>
    <div class="grid three plans">${plans.map((p) => {
      const saving = p.monthly_pence * 12 - p.annual_pence;
      const cta = (interval) => !paid(p)
        ? html`<a class="btn ghost block" href="${req.user ? DOWNLOAD_URL : '/register'}">${req.user ? 'Download the app' : 'Get started free'}</a>`
        : html`<form method="post" action="/billing/checkout">${csrfField(res)}<input type="hidden" name="plan" value="${p.id}"><input type="hidden" name="interval" value="${interval}"><button class="btn block">Upgrade to ${p.name}</button></form>`;
      return html`<article class="card plan ${p.id === 'pro' ? 'featured' : ''}">
        ${p.id === 'pro' ? html`<span class="tag">Popular</span>` : ''}
        <h3>${p.name}</h3><p class="muted">${p.tagline}</p>
        <div class="when-month"><p class="price">${paid(p) ? money(p.monthly_pence) : '£0'}<span>/month</span></p><p class="note">${paid(p) ? 'Billed monthly' : 'Free forever'}</p>${cta('month')}</div>
        <div class="when-year"><p class="price">${paid(p) ? money(p.annual_pence) : '£0'}<span>/year</span></p><p class="note">${paid(p) && saving > 0 ? `Save ${money(saving)} a year` : paid(p) ? 'Billed yearly' : 'Free forever'}</p>${cta('year')}</div>
        <ul class="ticks">${p.features.split('\n').filter(Boolean).map((f) => html`<li>${icon('check')} ${f}</li>`)}</ul>
      </article>`;
    })}</div>
  </div>`;
}

const cta = (req) => html`<section class="cta"><div class="wrap card glow">
  <img src="/img/icon.webp" alt="Shark Nexus icon" width="180" height="180" loading="lazy">
  <div><h2>Ready to dive in?</h2><p class="lead">Claim your username and bring your crew together.</p>
  <div class="actions">${req.user ? html`<a class="btn" href="/dashboard">Open your dashboard</a>` : html`<a class="btn" href="/register">Create account</a>`}<a class="btn ghost" href="${DOWNLOAD_URL}">Download Shark Nexus</a></div></div></div></section>`;

router.get('/', async (req, res) => {
  const [s, plans, features] = await Promise.all([getSettings(), getPlans(), q('SELECT * FROM features WHERE published ORDER BY position, id LIMIT 8')]);
  const lines = s.hero_headline.match(/[^.!?]+[.!?]*/g) || [s.hero_headline];
  const showcase = (id, eyebrow, title, text, points, mock, flip) => html`<section class="showcase ${flip ? 'flip' : ''}" id="${id}"><div class="wrap split">
    <div class="reveal"><p class="eyebrow">${eyebrow}</p><h2>${title}</h2><p class="lead">${text}</p>
      <ul class="ticks">${points.map((p) => html`<li>${icon('check')} ${p}</li>`)}</ul></div>
    <div class="reveal">${mock}</div></div></section>`;
  const org = { '@context': 'https://schema.org', '@type': 'Organization', name: 'Shark Gaming Technologies', url: baseUrl(req), logo: `${baseUrl(req)}/img/icon-512.png` };
  page(req, res, {
    body: html`<section class="hero"><div class="wrap">
      <img class="hero-icon" src="/img/icon.webp" alt="Shark Nexus" width="132" height="132">
      <p class="eyebrow">By Shark Gaming Technologies</p>
      <h1>${lines.map((l) => html`<span>${l.trim()} </span>`)}</h1>
      <p class="lead">${s.hero_subtitle}</p>
      <div class="actions"><a class="btn lg" href="${DOWNLOAD_URL}">${icon('download')} Download Shark Nexus</a><a class="btn lg ghost" href="/features">Explore Features</a><a class="btn lg ghost" href="${req.user ? '/dashboard' : '/register'}">${req.user ? 'Your Dashboard' : 'Create Account'}</a></div>
      <div class="actions">${mobileButtons()}</div>
      <div class="hero-mock">${chatMock()}<p class="caption">Illustrative interface preview</p></div>
    </div></section>
    <section><div class="wrap center"><p class="eyebrow">The platform</p><h2>${s.showcase_title}</h2><p class="lead">${s.showcase_intro}</p>
      <div class="grid four">${features.map((f) => html`<article class="card feature reveal"><span class="chip">${icon(f.icon)}</span><h3>${f.title}</h3><p class="muted">${f.summary}</p></article>`)}</div></div></section>
    ${showcase('messaging', 'Messaging', 'Conversations that keep their shape', 'Channels for the big picture, private messages and group chats for everything else.', ['Replies, reactions and mentions', 'File and clip sharing', 'Custom community emojis'], chatMock())}
    ${showcase('voice', 'Voice communication', 'Drop in and talk', 'Open voice rooms mean nobody has to schedule a call to hang out.', ['Push-to-talk and voice activity', 'Per-person volume', 'A voice bar that stays with you'], voiceMock(), true)}
    ${showcase('video', 'Video calls', 'See the play, not just hear about it', 'Video calls and screen sharing for coaching, reviews and watch parties.', ['Share a window or full screen', 'Group video tiles', 'Voice controls in one place'], videoMock())}
    ${showcase('communities', 'Communities and moderation', 'Run your community your way', 'Roles, permissions and moderation tools keep spaces welcoming as they grow.', ['Granular roles', 'Filters, timeouts and bans', 'A clear record of moderator actions'], modMock(), true)}
    ${showcase('customisation', 'Customisation', 'Your colours. Your identity.', 'Themes and rich profiles let you look like you, not like everyone else.', ['Accent themes', 'Detailed profiles', 'Notification control'], themeMock())}
    <section><div class="wrap center"><p class="eyebrow">Gaming features</p><h2>Built around how you play</h2>
      <div class="grid three">${[['swords', 'Squads and clans', 'Group chats for tonight’s team, communities for the whole clan.'], ['calendar-days', 'Tournaments and events', 'Put scrims, raids and streams on a shared calendar.'], ['bot', 'Bots and automation', 'Hand routine welcomes and reminders to automation.']].map(([i, t, d]) => html`<article class="card feature reveal"><span class="chip">${icon(i)}</span><h3>${t}</h3><p class="muted">${d}</p></article>`)}</div></div></section>
    <section id="premium"><div class="wrap center"><p class="eyebrow">Premium subscriptions</p><h2>Start free. Upgrade when you want more.</h2>${planCards(req, res, plans)}<p><a class="link" href="/pricing">Compare all plans ${icon('arrow-right')}</a></p></div></section>
    ${cta(req)}
    <script type="application/ld+json">${raw(JSON.stringify(org).replace(/</g, '\\u003c'))}</script>`,
  });
});

router.get('/features', async (req, res) => {
  const features = await q('SELECT * FROM features WHERE published ORDER BY position, id');
  const groups = [...new Set(features.map((f) => f.category))];
  page(req, res, {
    title: 'Features', description: 'Messaging, voice, video, screen sharing, communities, moderation, bots, themes and more in Shark Nexus.',
    body: html`${pageHead('Features', 'One platform. Every way to connect.', 'From a quick private message to a thousand-strong gaming community.')}
      <div class="wrap">
        <nav class="filters" aria-label="Feature categories">${groups.map((g, i) => html`<a href="#g${i}">${g}</a>`)}</nav>
        ${groups.map((g, i) => html`<section class="group" id="g${i}"><h2>${g}</h2><div class="grid three">${features.filter((f) => f.category === g).map((f) => html`<article class="card feature reveal"><span class="chip">${icon(f.icon)}</span><h3>${f.title}</h3><p class="muted">${f.summary}</p></article>`)}</div></section>`)}
        <section class="split"><div>${voiceMock()}</div><div>${modMock()}</div></section>
      </div>${cta(req)}`,
  });
});

router.get('/communities', (req, res) => {
  const kinds = [['swords', 'Competitive teams', 'Scrim calendars, private strategy rooms and roles for captains, players and coaches.'], ['castle', 'Clans and guilds', 'Separate spaces for raids, recruiting and off-topic chat, with ranks that mean something.'], ['radio', 'Creators and streamers', 'Give your audience a home between streams, with announcements and events.'], ['hammer', 'Modding and dev groups', 'Share builds and files, collect feedback and keep discussions searchable.'], ['coffee', 'Friend groups', 'An always-open voice room and a chat that remembers the good clips.'], ['graduation-cap', 'Clubs and societies', 'Organise meet-ups and manage membership without spreadsheets.']];
  page(req, res, {
    title: 'Communities', description: 'Build gaming communities with channels, roles, events and moderation on Shark Nexus.',
    body: html`${pageHead('Communities', 'Find your people. Then give them a home.', 'Whatever brings you together, shape the space around it.')}
      <div class="wrap">
        <section><div class="grid three">${kinds.map(([i, t, d]) => html`<article class="card feature reveal"><span class="chip">${icon(i)}</span><h3>${t}</h3><p class="muted">${d}</p></article>`)}</div></section>
        <section class="split"><div class="reveal"><h2>Start a community in four steps</h2><ol class="steps">${[['Name it', 'Pick a name, icon and short description.'], ['Shape it', 'Add text channels, voice rooms and your first roles.'], ['Set the rules', 'Turn on moderation tools and choose your moderators.'], ['Invite your crew', 'Share an invite and schedule your first event.']].map(([t, d]) => html`<li><b>${t}</b><span>${d}</span></li>`)}</ol>
          <div class="actions"><a class="btn" href="/register">Create account</a><a class="btn ghost" href="/pricing">See Community Pro</a></div></div><div class="reveal">${modMock()}</div></section>
      </div>`,
  });
});

router.get('/pricing', async (req, res) => {
  const plans = await getPlans();
  const faqs = await q('SELECT * FROM faqs WHERE published ORDER BY position, id');
  const rows = [['Messaging', 'Standard', 'Standard', 'Standard'], ['Community access', 1, 1, 1], ['Voice communication', 1, 1, 1], ['Video calls', 'Standard', 'Standard', 'Standard'],
    ['Customisation', 'Basic', 'Advanced', 'Advanced'], ['Premium themes', 0, 1, 1], ['Storage', 'Standard', 'Increased', 'Expanded'], ['Upload limits', 'Standard', 'Higher', 'Higher'],
    ['Advanced community analytics', 0, 0, 1], ['Enhanced community management', 0, 0, 1], ['Advanced automation', 0, 0, 1], ['Additional community branding', 0, 0, 1], ['Moderation analytics', 0, 0, 1]];
  const cell = (v) => (v === 1 ? html`${icon('check', 'ok')}<span class="sr">Included</span>` : v === 0 ? html`<span class="muted">—<span class="sr">Not included</span></span>` : v);
  page(req, res, {
    title: 'Pricing', description: `Shark Nexus is free. Nexus Pro from ${money(plans[1]?.monthly_pence)} and Community Pro from ${money(plans[2]?.monthly_pence)} a month.`,
    body: html`${pageHead('Pricing', 'Plans that grow with your community', 'Prices in pounds sterling. Cancel whenever you like.')}
      <div class="wrap">
        <section class="center">${planCards(req, res, plans)}</section>
        <section><h2>Compare plans</h2><div class="table-wrap compare"><table><thead><tr><th scope="col">Feature</th>${plans.map((p) => html`<th scope="col">${p.name}</th>`)}</tr></thead>
          <tbody>${rows.map(([n, ...v]) => html`<tr><th scope="row">${n}</th>${v.map((x) => html`<td>${cell(x)}</td>`)}</tr>`)}</tbody></table></div></section>
        <section class="split top"><div class="card"><h2>${icon('rotate-ccw')} Cancelling</h2><p>Cancel any time from <a href="/account/subscription">Subscription Management</a>. Your paid features stay until the end of the period you have already paid for, and you are not charged again. Your statutory rights are not affected.</p><p class="muted">Payments are handled securely by Stripe. We never see or store your card details.</p></div>
          <div><h2>Questions</h2>${faqs.map((f) => html`<details class="faq"><summary>${f.question}</summary><p>${f.answer}</p></details>`)}</div></section>
      </div>`,
  });
});

router.get('/download', async (req, res) => {
  const [s, latest, releases] = await Promise.all([getSettings(), latestDownload(), q('SELECT * FROM releases WHERE published ORDER BY created_at DESC LIMIT 20')]);
  page(req, res, {
    title: 'Download for Windows', description: 'Download Shark Nexus for Windows 10 and Windows 11 (x64).',
    body: html`${pageHead('Download centre', 'Shark Nexus for Windows', 'For Windows 10 and Windows 11 on x64 PCs.')}
      <div class="wrap">
        <section class="split"><div class="card glow dl">
          <img src="/img/icon-192.png" alt="" width="96" height="96">
          <h2>Windows x64 installer</h2>
          <p class="os"><span>${icon('monitor')} Windows 10</span><span>${icon('monitor')} Windows 11</span><span>${icon('cpu')} x64</span></p>
          ${latest
            ? html`<p>Version <strong>${latest.version}</strong> · released ${date(latest.created_at)}${latest.size ? ` · ${bytes(latest.size)}` : ''}</p>
              <a class="btn lg block" href="/download/windows/${latest.id}" rel="nofollow">${icon('download')} Download for Windows</a>
              ${latest.sha256 ? html`<p class="muted hash">SHA-256: <code>${latest.sha256}</code></p>` : ''}`
            : html`<a class="btn lg block" href="${DOWNLOAD_URL}">${icon('download')} Download for Windows</a>`}
          <h3>Android and iOS</h3>
          <div class="actions">${mobileButtons()}</div>
        </div><div>${chatMock()}<p class="caption">Illustrative interface preview</p></div></section>
        <section class="split top"><div class="card"><h2>${icon('list-checks')} System requirements</h2>${prose(s.system_requirements)}</div>
          <div class="card"><h2>${icon('package-open')} Installation instructions</h2>${prose(s.install_instructions)}</div></section>
        <section id="release-notes"><h2>Release notes</h2>
          ${releases.length ? releases.map((r, i) => html`<details class="faq" ${i === 0 ? raw('open') : ''}><summary><span class="badge">v${r.version}</span> ${r.title} <small class="muted">${date(r.created_at)}</small></summary>${prose(r.body)}</details>`) : html`<p class="empty">${icon('scroll-text')} No release notes have been published yet.</p>`}
        </section>
      </div>`,
  });
});

router.get('/download/windows/:id', async (req, res, next) => {
  const d = await one('SELECT * FROM downloads WHERE id=$1 AND published', [Number(req.params.id) || 0]);
  if (!d || (!d.external_url && !d.file_name)) return next();
  await q('UPDATE downloads SET download_count = download_count + 1 WHERE id=$1', [d.id]);
  if (d.external_url) return res.redirect(302, d.external_url);
  res.set({ 'Content-Type': 'application/octet-stream', 'Content-Length': String(d.size), 'Content-Disposition': `attachment; filename="${d.file_name}"` });
  if (req.method === 'HEAD') return res.end();
  for (let seq = 0; !res.destroyed; seq++) {
    const chunk = await one('SELECT data FROM download_chunks WHERE download_id=$1 AND seq=$2', [d.id, seq]);
    if (!chunk) break;
    if (!res.write(chunk.data)) await new Promise((resolve) => { const done = () => { res.off('drain', done); res.off('close', done); resolve(); }; res.on('drain', done); res.on('close', done); });
  }
  res.end();
});

router.get('/about', async (req, res) => {
  const s = await getSettings();
  page(req, res, {
    title: 'About us', description: 'Shark Gaming Technologies builds Shark Nexus, a communication and community platform for players.',
    body: html`${pageHead('About us', 'Shark Gaming Technologies', 'We build the place your community comes home to.')}
      <div class="wrap"><section class="split top"><div class="card">${prose(s.about_body)}</div><div class="center"><img class="float" src="/img/icon.webp" alt="Shark Nexus icon" width="380" height="380"></div></section></div>${cta(req)}`,
  });
});

router.get('/help', async (req, res) => {
  const term = String(req.query.q || '').trim().slice(0, 100);
  const cat = HELP_CATEGORIES.find((c) => c[0] === req.query.category);
  const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`;
  const articles = await q(`SELECT slug, title, category, body FROM help_articles WHERE published AND ($1='' OR title ILIKE $2 OR body ILIKE $2) AND ($3::text IS NULL OR category=$3) ORDER BY category, title`, [term, like, cat?.[0] ?? null]);
  const faqs = term || cat ? [] : await q('SELECT * FROM faqs WHERE published ORDER BY position, id');
  page(req, res, {
    title: cat ? `${cat[1]} help` : 'Help Centre', description: 'Search Shark Nexus help for accounts, downloads, messaging, voice, subscriptions and billing.', noindex: !!term,
    body: html`${pageHead('Help Centre', 'How can we help?')}
      <div class="wrap">
        <form class="search" role="search" action="/help"><label class="sr" for="q">Search help articles</label>${icon('search')}<input id="q" name="q" type="search" value="${term}" placeholder="Search articles…"><button class="btn">Search</button></form>
        <nav class="grid four cats" aria-label="Help categories">${HELP_CATEGORIES.map(([id, label, i]) => html`<a class="card ${cat?.[0] === id ? 'on' : ''}" href="/help?category=${id}">${icon(i)}<span>${label}</span></a>`)}</nav>
        <section><h2>${term ? `Results for “${term}”` : cat ? cat[1] : 'All articles'}</h2>
          ${articles.length ? html`<ul class="articles">${articles.map((a) => html`<li><a href="/help/${a.slug}"><span><b>${a.title}</b><small>${a.body.replace(/[*#-]/g, '').slice(0, 110)}…</small></span>${icon('arrow-right')}</a></li>`)}</ul>` : html`<p class="empty">${icon('search-x')} No articles matched. <a href="/help">Clear search</a> or <a href="/contact?type=technical">contact support</a>.</p>`}
        </section>
        ${faqs.length ? html`<section><h2>Frequently asked questions</h2>${faqs.map((f) => html`<details class="faq"><summary>${f.question}</summary><p>${f.answer}</p></details>`)}</section>` : ''}
        <section class="card center"><h2>Still stuck?</h2><p class="muted">Open a support ticket and follow the replies from your dashboard.</p><div class="actions"><a class="btn" href="/account/tickets/new">Open a ticket</a><a class="btn ghost" href="/contact">Contact us</a></div></section>
      </div>`,
  });
});

router.get('/help/:slug', async (req, res, next) => {
  const a = await one('SELECT * FROM help_articles WHERE slug=$1 AND published', [req.params.slug]);
  if (!a) return next();
  const cat = HELP_CATEGORIES.find((c) => c[0] === a.category);
  const more = await q('SELECT slug, title FROM help_articles WHERE published AND category=$1 AND id<>$2 ORDER BY title LIMIT 5', [a.category, a.id]);
  page(req, res, {
    title: a.title, description: a.body.replace(/[*#-]/g, '').slice(0, 150),
    body: html`<div class="wrap narrow"><nav class="crumbs" aria-label="Breadcrumb"><a href="/help">Help Centre</a> / <a href="/help?category=${a.category}">${cat?.[1] || a.category}</a></nav>
      <article class="card"><h1>${a.title}</h1><p class="muted">Updated ${date(a.updated_at)}</p>${prose(a.body)}</article>
      ${more.length ? html`<section><h2>Related</h2><ul class="articles">${more.map((m) => html`<li><a href="/help/${m.slug}"><b>${m.title}</b>${icon('arrow-right')}</a></li>`)}</ul></section>` : ''}
      <p class="muted">Did this not solve it? <a href="/contact?type=technical">Contact support</a>.</p></div>`,
  });
});

router.get('/contact', async (req, res) => {
  const s = await getSettings();
  const type = CONTACT_TYPES.some((t) => t[0] === req.query.type) ? req.query.type : 'general';
  page(req, res, {
    title: 'Contact', description: 'Contact Shark Gaming Technologies about support, billing, business or partnerships.',
    body: html`${pageHead('Contact', 'Talk to the team', s.contact_note)}
      <div class="wrap"><section class="split top contact">
        <form class="card" method="post" action="/contact">${csrfField(res)}
          ${field('What is it about?', 'type', { options: CONTACT_TYPES, value: type })}
          <div class="two">${field('Your name', 'name', { required: true, max: 80, autocomplete: 'name', value: req.user?.display_name })}${field('Email', 'email', { type: 'email', required: true, max: 200, autocomplete: 'email', value: req.user?.email })}</div>
          ${field('Subject', 'subject', { required: true, max: 150 })}
          ${field('Message', 'message', { rows: 6, required: true, max: 5000, min: 10 })}
          <div class="hp" aria-hidden="true"><label>Website<input name="website" tabindex="-1" autocomplete="off"></label></div>
          <button class="btn lg">${icon('send')} Send message</button></form>
        <div class="stack">${[['life-buoy', 'Help Centre', 'Search answers to common questions.', '/help'], ['ticket', 'Support tickets', 'Signed-in users can track replies.', '/account/tickets'], ['handshake', 'Partnerships', 'Events, creators and sponsorships.', '/contact?type=partnerships']].map(([i, t, d, h]) => html`<a class="card row" href="${h}"><span class="chip">${icon(i)}</span><span><b>${t}</b><small class="muted">${d}</small></span></a>`)}</div>
      </section></div>`,
  });
});

router.post('/contact', rateLimit('contact', 6, 600_000), async (req, res) => {
  const b = req.body;
  const clean = (v, n) => String(v || '').trim().slice(0, n);
  const [name, email, subject, message] = [clean(b.name, 80), clean(b.email, 200), clean(b.subject, 150), clean(b.message, 5000)];
  const type = CONTACT_TYPES.some((t) => t[0] === b.type) ? b.type : 'general';
  if (!name || !/^\S+@\S+\.\S+$/.test(email) || !subject || message.length < 10) {
    res.flash('error', 'Please fill in every field with a valid email and a message of at least 10 characters.');
    return res.redirect(303, `/contact?type=${type}`);
  }
  if (!b.website) await q('INSERT INTO contact_messages (type, name, email, subject, message) VALUES ($1,$2,$3,$4,$5)', [type, name, email, subject, message]);
  res.flash('success', 'Thanks, your message has been received. We will reply by email.');
  res.redirect(303, `/contact?type=${type}`);
});

for (const [route, key, title] of [['/privacy', 'privacy_body', 'Privacy Policy'], ['/terms', 'terms_body', 'Terms of Service']]) {
  router.get(route, async (req, res) => {
    const s = await getSettings();
    page(req, res, { title, description: `The Shark Nexus ${title}.`, body: html`${pageHead('Legal', title)}<div class="wrap narrow"><div class="card">${prose(s[key])}</div></div>` });
  });
}

router.get('/robots.txt', (req, res) => res.type('text').send(`User-agent: *\nDisallow: /admin\nDisallow: /account\nDisallow: /dashboard\nDisallow: /reset\nSitemap: ${baseUrl(req)}/sitemap.xml\n`));
router.get('/sitemap.xml', async (req, res) => {
  const slugs = (await q('SELECT slug FROM help_articles WHERE published')).map((a) => `/help/${a.slug}`);
  const urls = ['/', '/features', '/download', '/pricing', '/about', '/communities', '/help', '/contact', '/privacy', '/terms', ...slugs];
  res.type('xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${baseUrl(req)}${u}</loc></url>`).join('')}</urlset>`);
});
router.get('/site.webmanifest', (_req, res) => res.json({ name: 'Shark Nexus', short_name: 'Nexus', start_url: '/', display: 'standalone', background_color: '#07070d', theme_color: '#07070d', icons: [192, 512].map((n) => ({ src: `/img/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png' })) }));
router.get('/favicon.ico', (_req, res) => res.redirect(301, '/img/icon-32.png'));
router.get('/health', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); }
});
