// Redeem codes (vouchers): an administrator creates them, members swap them for time on a paid plan.
import { randomInt } from 'node:crypto';
import { pool, one } from '../db.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O or 1/I, so codes can be read aloud
export const randomCode = () => `SNX-${Array.from({ length: 3 }, () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')).join('-')}`;
export const normaliseCode = (v) => String(v || '').replace(/\s+/g, '').toUpperCase().slice(0, 40);

// The plan a member currently has from codes (Community Pro wins over Nexus Pro), with the date it runs out.
export const activeVoucher = (userId) => one(`SELECT r.plan, p.name AS plan_name, max(r.ends_at) AS ends_at FROM redemptions r JOIN plans p ON p.id=r.plan
  WHERE r.user_id=$1 AND r.ends_at > now() GROUP BY r.plan, p.name, p.position ORDER BY p.position DESC LIMIT 1`, [userId]);

// Returns { error } or { planName, endsAt }. Row locks stop two requests using the last place on a code.
export async function redeemCode(userId, input) {
  const client = await pool.connect();
  const first = async (text, params) => (await client.query(text, params)).rows[0];
  try {
    await client.query('BEGIN');
    await client.query('SELECT 1 FROM users WHERE id=$1 FOR UPDATE', [userId]);
    const c = await first(`SELECT c.*, p.name AS plan_name, (c.expires_at IS NOT NULL AND c.expires_at <= now()) AS expired
      FROM redeem_codes c JOIN plans p ON p.id=c.plan WHERE c.code=$1 FOR UPDATE OF c`, [normaliseCode(input)]);
    let error;
    if (!c || !c.active) error = 'That code is not valid.';
    else if (c.expired) error = 'That code has expired.';
    else if (await first('SELECT 1 FROM redemptions WHERE code_id=$1 AND user_id=$2', [c.id, userId])) error = 'You have already used that code.';
    else if (c.uses >= c.max_uses) error = 'That code has been fully used.';
    if (error) { await client.query('ROLLBACK'); return { error }; }
    // a second code for the same plan adds its time on the end
    const { ends_at: endsAt } = await first(`INSERT INTO redemptions (code_id, user_id, plan, ends_at)
      SELECT $1,$2,$3, greatest(now(), coalesce(max(ends_at), now())) + make_interval(days => $4) FROM redemptions WHERE user_id=$2 AND plan=$3
      RETURNING ends_at`, [c.id, userId, c.plan, c.days]);
    await client.query('UPDATE redeem_codes SET uses=uses+1 WHERE id=$1', [c.id]);
    await client.query('COMMIT');
    return { planName: c.plan_name, endsAt };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
