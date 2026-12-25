// Talks to the Shark Nexus app server: "Log in with Shark Nexus" (authorisation code with PKCE) and the linked profile.
import { createHash } from 'node:crypto';
import { q, one } from '../db.js';

export const APP_URL = (process.env.NEXUS_APP_URL || 'https://app.sharknexus.co.uk').trim().replace(/\/$/, '');
export const callbackUrl = (req) => `${req.protocol}://${req.get('host')}/auth/nexus/callback`;
export const challengeFor = (verifier) => createHash('sha256').update(verifier).digest('base64url');

export async function appApi(method, path, { body, link } = {}) {
  const r = await fetch(`${APP_URL}/api${path}`, {
    method, signal: AbortSignal.timeout(6000),
    headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(link ? { authorization: `Website ${link}` } : {}) },
    body: body && JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.message || `App server answered ${r.status}`), { status: r.status, app: true });
  return data;
}

// The button only appears once the app server supports it and allows this website, so the two can be updated in any order.
const checks = new Map();
export async function nexusReady(req) {
  const url = callbackUrl(req);
  const known = checks.get(url);
  if (known && known.until > Date.now()) return known.ok;
  if (checks.size > 20) checks.clear();
  const ok = await fetch(`${APP_URL}/api/connect/check?redirect=${encodeURIComponent(url)}`, { signal: AbortSignal.timeout(2500) }).then((r) => r.ok, () => false);
  checks.set(url, { ok, until: Date.now() + (ok ? 600_000 : 30_000) });
  return ok;
}

export const linkOf = (userId) => one('SELECT * FROM nexus_links WHERE user_id=$1', [userId]);

const avatarOf = (u) => (typeof u.avatar === 'string' && u.avatar.startsWith(`${APP_URL}/files/`) ? u.avatar : null);
const badgesOf = (u) => JSON.stringify((Array.isArray(u.badges) ? u.badges : []).slice(0, 20)
  .map((b) => ({ name: String(b.name).slice(0, 40), colour: /^#[0-9a-f]{6}$/i.test(b.colour) ? b.colour : '#7c5cff' })));

// The Pro and boosts a person has in the app. Only plain, expected values are kept.
const subscriptionOf = (u) => {
  const when = (v) => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? v : null);
  const { pro, boosts } = u.subscription || {};
  return JSON.stringify({
    pro: pro ? { paid: !!pro.paid, renews: !!pro.renews, late: !!pro.late, until: when(pro.until) } : null,
    boosts: boosts ? { count: Number(boosts.count) || 0, renews: !!boosts.renews, until: when(boosts.until) } : null,
  });
};
const columns = (u) => [u.username, u.displayName, avatarOf(u), badgesOf(u), u.proUntil, subscriptionOf(u)];

export const saveLink = (db, userId, u, link) => db.query(`INSERT INTO nexus_links (user_id, nexus_id, token, username, display_name, avatar, badges, pro_until, subscription)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (user_id) DO UPDATE SET nexus_id=$2, token=$3, username=$4, display_name=$5, avatar=$6, badges=$7, pro_until=$8, subscription=$9, synced_at=now()`,
[userId, u.id, link, ...columns(u)]);

// Refreshes the stored profile when it is older than maxAge. If the app server is unreachable the last copy is shown.
export async function freshLink(userId, maxAge = 300_000) {
  const link = await linkOf(userId);
  if (!link?.token || Date.now() - new Date(link.synced_at).getTime() < maxAge) return link;
  try {
    const u = await appApi('GET', '/connect/me', { link: link.token });
    await q('UPDATE nexus_links SET username=$2, display_name=$3, avatar=$4, badges=$5, pro_until=$6, subscription=$7, synced_at=now() WHERE user_id=$1 AND token=$8', [userId, ...columns(u), link.token]);
  } catch (e) {
    // disconnected inside the app: keep who it was, so logging in with Shark Nexus still finds this account
    if (e.status === 401) await q("UPDATE nexus_links SET token='', avatar=NULL, badges='[]', pro_until=NULL, subscription=NULL WHERE user_id=$1 AND token=$2", [userId, link.token]);
    else { console.error('nexus sync:', e.message); return link; }
  }
  return linkOf(userId);
}

// Keeps plans right for people who have not visited lately, so the admin panel's numbers stay true.
export async function syncLinks() {
  const rows = await q("SELECT user_id FROM nexus_links WHERE token<>'' AND synced_at < now() - interval '1 hour' ORDER BY synced_at LIMIT 200");
  for (const r of rows) await freshLink(r.user_id);
}

// Nexus Pro from the app as this website's plan, or null.
export function appPlan(link) {
  if (!link?.token || !link.pro_until || new Date(link.pro_until) <= new Date()) return null;
  const pro = link.subscription?.pro;
  const until = pro?.until || link.pro_until;
  return { plan_name: 'Nexus Pro', paid: !!pro?.paid, renews: !!pro?.renews, late: !!pro?.late, until, forever: new Date(until).getFullYear() > 2100 };
}
