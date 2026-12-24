import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { q, one } from '../db.js';

const scryptAsync = promisify(scrypt);
const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const token = (n = 32) => randomBytes(n).toString('base64url');
export const sha256 = (s) => createHash('sha256').update(s).digest('hex');
export const safeEqual = (a, b) => timingSafeEqual(Buffer.from(sha256(String(a))), Buffer.from(sha256(String(b))));

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64, SCRYPT);
  return `${salt.toString('base64')}:${key.toString('base64')}`;
}
export async function verifyPassword(password, stored) {
  const [salt, key] = String(stored).split(':');
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), 64, SCRYPT);
  return timingSafeEqual(actual, Buffer.from(key, 'base64'));
}
// used so unknown emails take as long as wrong passwords
export const DUMMY_HASH = await hashPassword(token());

export const passwordProblem = (p) =>
  typeof p !== 'string' || p.length < 10 ? 'Use at least 10 characters for your password.' : p.length > 200 ? 'That password is too long.' : null;

export const PERMISSIONS = {
  users: 'Manage users',
  content: 'Manage website content and releases',
  billing: 'Manage subscriptions and pricing',
  support: 'Manage support and contact messages',
  admins: 'Manage administrators and view audit logs',
};

export function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

export function setCookie(req, res, name, value, maxAgeSeconds) {
  const attrs = [`${name}=${value}`, 'Path=/', 'HttpOnly', `Max-Age=${maxAgeSeconds}`];
  // PREVIEW_COOKIES lets sign-in work inside an embedded (cross-site) development preview.
  if (req.secure && process.env.PREVIEW_COOKIES === '1') attrs.push('Secure', 'SameSite=None', 'Partitioned');
  else {
    attrs.push('SameSite=Lax');
    if (req.secure) attrs.push('Secure');
  }
  res.append('Set-Cookie', attrs.join('; '));
}

const SESSION_DAYS = 30;
export async function startSession(req, res, userId) {
  const t = token();
  await q(`INSERT INTO sessions (token_hash, user_id, user_agent, expires_at) VALUES ($1,$2,$3, now() + interval '${SESSION_DAYS} days')`,
    [sha256(t), userId, String(req.get('user-agent') || '').slice(0, 250)]);
  await q('UPDATE users SET last_login_at = now() WHERE id=$1', [userId]);
  setCookie(req, res, 'sn_session', t, SESSION_DAYS * 86400);
}

export async function loadUser(req) {
  const t = parseCookies(req).sn_session;
  if (!t) return null;
  const user = await one(`SELECT u.id, u.email, u.role, u.permissions, u.status, u.stripe_customer_id, u.created_at,
      p.username, p.display_name, p.bio, p.country, p.accent, p.email_announcements, s.token_hash AS session_hash
    FROM sessions s JOIN users u ON u.id = s.user_id JOIN profiles p ON p.user_id = u.id
    WHERE s.token_hash = $1 AND s.expires_at > now() AND u.status = 'active'`, [sha256(t)]);
  return user;
}

export function requireUser(req, res, next) {
  if (req.user) return next();
  res.redirect(303, `/login?next=${encodeURIComponent(req.originalUrl)}`);
}

export const isAdmin = (user) => user?.role === 'admin';
export const can = (user, perm) => isAdmin(user) && user.permissions.includes(perm);

export const requirePermission = (perm) => (req, res, next) => {
  if (!req.user) return res.redirect(303, `/login?next=${encodeURIComponent(req.originalUrl)}`);
  if (perm ? can(req.user, perm) : isAdmin(req.user)) return next();
  res.status(403);
  next(Object.assign(new Error('You do not have permission to view this page.'), { status: 403 }));
};

export async function audit(req, action, target = '') {
  await q('INSERT INTO audit_logs (actor_id, actor_email, action, target, ip) VALUES ($1,$2,$3,$4,$5)',
    [req.user?.id ?? null, req.user?.email ?? 'system', action, String(target).slice(0, 300), req.ip || '']);
}

const buckets = new Map();
export const rateLimit = (name, max, windowMs) => (req, res, next) => {
  const key = `${name}:${req.ip}`;
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || b.reset < now) buckets.set(key, (b = { n: 0, reset: now + windowMs }));
  if (++b.n > max) return next(Object.assign(new Error('Too many attempts. Please wait a few minutes and try again.'), { status: 429 }));
  next();
};
setInterval(() => { const now = Date.now(); for (const [k, b] of buckets) if (b.reset < now) buckets.delete(k); }, 600_000).unref();
