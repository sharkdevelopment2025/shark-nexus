import { Router } from 'express';
import { q, one, pool } from '../db.js';
import { html, raw, icon, date, bytes } from '../lib/html.js';
import { page, pageHead, prose, field, csrfField, baseUrl } from '../views/layout.js';
import { shot, phones } from '../views/shots.js';
import { rateLimit } from '../lib/auth.js';

export const DOWNLOAD_URL = 'https://app.sharknexus.co.uk/download';
const ANDROID_URL = `${DOWNLOAD_URL}/android`;
const IOS_URL = `${DOWNLOAD_URL}/ios`;

const mobileButtons = () => html`<a class="btn ghost" href="${ANDROID_URL}">${icon('smartphone')} Download Android APK</a><a class="btn ghost" href="${IOS_URL}">${icon('smartphone')} Download for iPhone</a>`;

export const router = Router();

export const getSettings = async () => Object.fromEntries((await q('SELECT key, value FROM settings')).map((r) => [r.key, r.value]));
export const getPlans = () => q('SELECT * FROM plans ORDER BY position');
export const latestDownload = () => one(`SELECT * FROM downloads WHERE published AND (external_url IS NOT NULL OR file_name IS NOT NULL) ORDER BY created_at DESC LIMIT 1`);

export const HELP_CATEGORIES = [
  ['accounts', 'Accounts', 'circle-user-round'], ['downloads', 'Downloads', 'download'], ['messaging', 'Messaging', 'message-square'],
  ['communities', 'Communities', 'users-round'], ['voice-video', 'Voice & video', 'headphones'], 
  ['troubleshooting', 'Troubleshooting', 'wrench'],
];
export const CONTACT_TYPES = [['general', 'General enquiry'], ['technical', 'Technical support'], ['business', 'Business enquiry'], ['partnerships', 'Partnerships']];

// What there is to do together, beyond talking. Shown on the home and features pages.
const PLAY = [
  ['globe', 'SharkWorld', 'Walk around Nexus Plaza in 3D as your own character. Meet people, chat and dance by the stage.'],
  ['house', 'SharkLand', 'Claim a free plot, build a home on it with friends and choose who can visit.'],
  ['blocks', 'SharkCreator', 'Make obstacle courses from ready-made parts, publish them and race for the best time.'],
  ['ticket', 'Bingo Hall', '90-ball bingo with the traditional calls. Always free to join, with prizes set by our team.'],
  ['swords', 'SharkGames', 'Chess, checkers, Four in a Row and tic-tac-toe, against friends, new people or the computer.'],
  ['newspaper', 'Feed', 'Post pictures and clips, follow people and see what everyone has been making.'],
];
const playCards = () => html`<div class="grid three">${PLAY.map(([i, t, d]) => html`<article class="card feature reveal"><span class="chip">${icon(i)}</span><h3>${t}</h3><p class="muted">${d}</p></article>`)}</div>`;

const cta = (req) => html`<section class="cta"><div class="wrap card glow">
  <img src="/img/icon.webp" alt="Shark Nexus icon" width="180" height="180" loading="lazy">
  <div><h2>Ready to dive in?</h2><p class="lead">Claim your username and bring your crew together.</p>
  <div class="actions">${req.user ? html`<a class="btn" href="/dashboard">Open your dashboard</a>` : html`<a class="btn" href="/register">Create account</a>`}<a class="btn ghost" href="${DOWNLOAD_URL}">Download Shark Nexus</a></div></div></div></section>`;

router.get('/', async (req, res) => {
  const [s, features] = await Promise.all([getSettings(), q('SELECT * FROM features WHERE published ORDER BY position, id LIMIT 8')]);
  const lines = s.hero_headline.match(/[^.!?]+[.!?]*/g) || [s.hero_headline];
  const showcase = (id, eyebrow, title, text, points, picture, flip) => html`<section class="showcase ${flip ? 'flip' : ''}" id="${id}"><div class="wrap split">
    <div class="reveal"><p class="eyebrow">${eyebrow}</p><h2>${title}</h2><p class="lead">${text}</p>
      <ul class="ticks">${points.map((p) => html`<li>${icon('check')} ${p}</li>`)}</ul></div>
    <div class="reveal">${picture}</div></div></section>`;
  const org = { '@context': 'https://schema.org', '@type': 'Organization', name: 'Shark Gaming Technologies', url: baseUrl(req), logo: `${baseUrl(req)}/img/icon-512.png` };
  page(req, res, {
    body: html`<section class="hero"><div class="wrap">
      <img class="hero-icon" src="/img/icon.webp" alt="Shark Nexus" width="132" height="132">
      <p class="eyebrow">By Shark Gaming Technologies</p>
      <h1>${lines.map((l) => html`<span>${l.trim()} </span>`)}</h1>
      <p class="lead">${s.hero_subtitle}</p>
      <div class="actions"><a class="btn lg" href="${DOWNLOAD_URL}">${icon('download')} Download Shark Nexus</a><a class="btn lg ghost" href="/features">Explore Features</a><a class="btn lg ghost" href="${req.user ? '/dashboard' : '/register'}">${req.user ? 'Your Dashboard' : 'Create Account'}</a></div>
      <div class="actions">${mobileButtons()}</div>
      <div class="hero-shot">${shot('chat', { eager: true })}</div>
    </div></section>
    <section><div class="wrap center"><p class="eyebrow">The platform</p><h2>${s.showcase_title}</h2><p class="lead">${s.showcase_intro}</p>
      <div class="grid four">${features.map((f) => html`<article class="card feature reveal"><span class="chip">${icon(f.icon)}</span><h3>${f.title}</h3><p class="muted">${f.summary}</p></article>`)}</div></div></section>
    <section id="play"><div class="wrap center"><p class="eyebrow">New in Shark Nexus</p><h2>More than a place to talk</h2><p class="lead">Worlds to explore, land to build on and games to play, all in the same app and all free.</p>${playCards()}</div></section>
    ${showcase('sharkworld', 'SharkWorld', 'Meet up in Nexus Plaza', 'A shared 3D plaza where you can see your friends, not just their names.', ['Make your own character', 'Speech bubbles, waves and dances', 'Join a friend wherever they are'], shot('plaza'), true)}
    ${showcase('sharkland', 'SharkLand', 'Your own plot to build on', 'Put up walls, plant a garden, add a shark statue. Then invite people round.', ['One free plot for everyone', '40 pieces, in any colour', 'Build together with friends'], shot('land'))}
    ${showcase('sharkcreator', 'SharkCreator', 'Make a course. Dare them to beat it.', 'Place platforms, lifts, lava and spinning bars, test your course, then publish it for everyone.', ['No coding needed', 'Race other people live', 'Best times checked by our server'], shot('creator'), true)}
    ${showcase('bingo', 'Bingo Hall', 'Eyes down for a full house', 'Proper 90-ball bingo with a caller who knows two little ducks from two fat ladies.', ['Free to join, on PC or phone', 'Every ticket checked for you', 'Prizes sent to your private messages'], shot('bingo'))}
    ${showcase('sharkgames', 'SharkGames', 'A quick game while you wait', 'Challenge a friend or get matched with someone new, and climb the leaderboards.', ['Chess, checkers and more', 'Ratings and rematches', 'Practise against the computer'], shot('chess'), true)}
    ${showcase('messaging', 'Messaging', 'Conversations that keep their shape', 'Channels for the big picture, private messages for the rest, and a feed for the things worth showing off.', ['Replies, reactions and mentions', 'File and clip sharing', 'Custom community emojis'], shot('feed'))}
    ${showcase('voice', 'Voice and video', 'Drop in and talk', 'Open voice rooms mean nobody has to schedule a call to hang out. Turn on your camera or share your screen when you need to.', ['Voice rooms, video calls and stages', 'Share a window or your full screen', 'Push-to-talk and per-person volume'], shot('voice'), true)}
    ${showcase('communities', 'Communities and moderation', 'Run your community your way', 'Roles, permissions and moderation tools keep spaces welcoming as they grow.', ['Granular roles', 'Filters, timeouts and bans', 'A clear record of moderator actions'], shot('roles'))}
    ${showcase('customisation', 'Customisation', 'Your colours. Your identity.', 'Themes and rich profiles let you look like you, not like everyone else.', ['Accent themes', 'Detailed profiles', 'Notification control'], shot('theme'), true)}
    <section id="phones"><div class="wrap center"><p class="eyebrow">On your phone</p><h2>Take it all with you</h2><p class="lead">The same communities, worlds and games on Android and iPhone.</p>${phones()}<div class="actions">${mobileButtons()}</div></div></section>
    <section><div class="wrap center"><p class="eyebrow">Gaming features</p><h2>Built around how you play</h2>
      <div class="grid three">${[['swords', 'Squads and clans', 'Group chats for tonight’s team, communities for the whole clan.'], ['calendar-days', 'Tournaments and events', 'Put scrims, raids and streams on a shared calendar.'], ['bot', 'Bots and automation', 'Hand routine welcomes and reminders to automation.']].map(([i, t, d]) => html`<article class="card feature reveal"><span class="chip">${icon(i)}</span><h3>${t}</h3><p class="muted">${d}</p></article>`)}</div></div></section>
    ${cta(req)}
    <script type="application/ld+json">${raw(JSON.stringify(org).replace(/</g, '\\u003c'))}</script>`,
  });
});

router.get('/features', async (req, res) => {
  const features = await q('SELECT * FROM features WHERE published ORDER BY position, id');
  const groups = [...new Set(features.map((f) => f.category))];
  page(req, res, {
    title: 'Features', description: 'SharkWorld, SharkLand, SharkCreator, bingo and games, with messaging, voice, video, communities and moderation in one app.',
    body: html`${pageHead('Features', 'One platform. Every way to connect.', 'From a quick private message to a thousand-strong gaming community.')}
      <div class="wrap">
        <nav class="filters" aria-label="Feature categories"><a href="#play">Play and create</a>${groups.map((g, i) => html`<a href="#g${i}">${g}</a>`)}</nav>
        <section class="group" id="play"><h2>Play and create</h2>${playCards()}</section>
        ${groups.map((g, i) => html`<section class="group" id="g${i}"><h2>${g}</h2><div class="grid three">${features.filter((f) => f.category === g).map((f) => html`<article class="card feature reveal"><span class="chip">${icon(f.icon)}</span><h3>${f.title}</h3><p class="muted">${f.summary}</p></article>`)}</div></section>`)}
        <section class="split"><div>${shot('creator-edit')}</div><div>${shot('roles')}</div></section>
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
          <div class="actions"><a class="btn" href="/register">Create account</a></div></div><div class="reveal">${shot('roles')}</div></section>
      </div>`,
  });
});

// there is no pricing page; old links and bookmarks go to the home page
router.get('/pricing', (_req, res) => res.redirect(302, '/'));

router.get('/services', async (req, res, next) => {
  const s = await getSettings();
  if (s.services_enabled !== '1') return next();
  const [services, discordRaw] = [await q('SELECT * FROM services WHERE published ORDER BY position, id'), s.discord_url || ''];
  const discord = /^https:\/\/[^\s"'<>]+$/.test(discordRaw) ? discordRaw : '';
  const joinBtn = discord ? html`<a class="btn" href="${discord}" target="_blank" rel="noopener noreferrer">${icon('message-circle')} Join our Discord</a>` : '';
  page(req, res, {
    title: s.services_title || 'Services',
    description: (s.services_intro || 'Services offered through Shark Nexus.').replace(/[#*-]/g, '').slice(0, 155),
    body: html`${pageHead('Services', s.services_title || 'Our Services', s.services_intro || '')}
      <div class="wrap">
        ${joinBtn ? html`<div class="actions center">${joinBtn}</div>` : ''}
        ${services.length
          ? html`<div class="grid three">${services.map((sv) => html`<article class="card feature reveal"><h3>${sv.name}</h3>${sv.price ? html`<p class="svc-price">${sv.price}</p>` : ''}${sv.summary ? html`<p class="muted">${sv.summary}</p>` : ''}</article>`)}</div>`
          : html`<p class="empty">${icon('tag')} Services will be listed here soon.</p>`}
        ${joinBtn ? html`<section class="cta"><div class="card glow center"><h2>Questions about any of these?</h2><p class="lead">Hop into our Discord and just ask.</p><div class="actions">${joinBtn}</div></div></section>` : ''}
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
        </div><div>${shot('chat')}</div></section>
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
    title: cat ? `${cat[1]} help` : 'Help Centre', description: 'Search Shark Nexus help for accounts, downloads, messaging and voice.', noindex: !!term,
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
    title: 'Contact', description: 'Contact Shark Gaming Technologies about support, business or partnerships.',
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
  const on = await one("SELECT value FROM settings WHERE key='services_enabled'");
  const urls = ['/', '/features', '/download', '/about', '/communities', '/help', '/contact', '/privacy', '/terms', ...(on?.value === '1' ? ['/services'] : []), ...slugs];
  res.type('xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map((u) => `<url><loc>${baseUrl(req)}${u}</loc></url>`).join('')}</urlset>`);
});
router.get('/site.webmanifest', (_req, res) => res.json({ name: 'Shark Nexus', short_name: 'Nexus', start_url: '/', display: 'standalone', background_color: '#07070d', theme_color: '#07070d', icons: [192, 512].map((n) => ({ src: `/img/icon-${n}.png`, sizes: `${n}x${n}`, type: 'image/png' })) }));
router.get('/favicon.ico', (_req, res) => res.redirect(301, '/img/icon-32.png'));
router.get('/health', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true }); } catch { res.status(503).json({ ok: false }); }
});
