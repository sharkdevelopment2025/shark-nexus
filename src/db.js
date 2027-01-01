import pg from 'pg';
import { seed } from './seed.js';

// values pasted into a dashboard often keep their surrounding quotes or spaces
const connectionString = (process.env.DATABASE_URL || process.env.POSTGRES_URL || '').trim().replace(/^(["'])(.*)\1$/, '$2');
if (!connectionString) console.error('DATABASE_URL is not set. Locally: `docker compose up -d` and copy .env.example to .env.');

// each serverless instance keeps only a few connections
export const pool = new pg.Pool({ connectionString, max: process.env.VERCEL ? 3 : 10, idleTimeoutMillis: process.env.VERCEL ? 5000 : 30000 });
pool.on('error', (e) => console.error('postgres pool error:', e.message));

// A plain explanation of a failed connection, safe to show visitors: it never includes the address or password.
export function databaseProblem(error) {
  if (!connectionString) return 'No database is connected. Add a Postgres DATABASE_URL in your hosting settings, then redeploy.';
  let host;
  try {
    const url = new URL(connectionString);
    if (/^postgres(ql)?:$/.test(url.protocol)) host = url.hostname;
  } catch { /* reported below */ }
  if (!host) return 'DATABASE_URL is not a Postgres address. It should start with postgresql://';
  if (process.env.VERCEL && (host.endsWith('.railway.internal') || host === 'localhost' || host === '127.0.0.1')) {
    return 'DATABASE_URL points to a private address that Vercel cannot reach. Use a hosted Postgres such as Neon, then redeploy.';
  }
  return `The database connection failed (${error.code || 'no error code'}). Check DATABASE_URL, then redeploy.`;
}

export const q = async (text, params) => (await pool.query(text, params)).rows;
export const one = async (text, params) => (await q(text, params))[0] ?? null;

const schema = `
CREATE TABLE IF NOT EXISTS users (
  id serial PRIMARY KEY,
  email text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  permissions text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  stripe_customer_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  last_login_at timestamptz
);
CREATE TABLE IF NOT EXISTS profiles (
  user_id int PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  username text UNIQUE NOT NULL,
  display_name text NOT NULL,
  bio text NOT NULL DEFAULT '',
  country text NOT NULL DEFAULT '',
  accent text NOT NULL DEFAULT 'violet',
  email_announcements boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  user_agent text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS password_resets (
  token_hash text PRIMARY KEY,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS plans (
  id text PRIMARY KEY,
  name text NOT NULL,
  tagline text NOT NULL,
  monthly_pence int NOT NULL,
  annual_pence int NOT NULL,
  features text NOT NULL,
  position int NOT NULL
);
CREATE TABLE IF NOT EXISTS subscriptions (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  stripe_subscription_id text UNIQUE NOT NULL,
  plan text NOT NULL,
  billing_interval text NOT NULL,
  status text NOT NULL,
  amount_pence int NOT NULL,
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  canceled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS payments (
  id serial PRIMARY KEY,
  user_id int REFERENCES users ON DELETE SET NULL,
  stripe_invoice_id text UNIQUE NOT NULL,
  amount_pence int NOT NULL,
  currency text NOT NULL DEFAULT 'gbp',
  status text NOT NULL,
  description text NOT NULL DEFAULT '',
  failure_reason text,
  hosted_url text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS tickets (
  id serial PRIMARY KEY,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  subject text NOT NULL,
  category text NOT NULL,
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','pending','closed')),
  assignee_id int REFERENCES users ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ticket_messages (
  id serial PRIMARY KEY,
  ticket_id int NOT NULL REFERENCES tickets ON DELETE CASCADE,
  author_id int REFERENCES users ON DELETE SET NULL,
  staff boolean NOT NULL DEFAULT false,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS contact_messages (
  id serial PRIMARY KEY,
  type text NOT NULL,
  name text NOT NULL,
  email text NOT NULL,
  subject text NOT NULL,
  message text NOT NULL,
  status text NOT NULL DEFAULT 'new',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS announcements (
  id serial PRIMARY KEY,
  title text NOT NULL,
  body text NOT NULL,
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS releases (
  id serial PRIMARY KEY,
  version text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS downloads (
  id serial PRIMARY KEY,
  version text NOT NULL,
  file_name text,
  size bigint,
  sha256 text,
  external_url text,
  published boolean NOT NULL DEFAULT false,
  download_count int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS download_chunks (
  download_id int NOT NULL REFERENCES downloads ON DELETE CASCADE,
  seq int NOT NULL,
  data bytea NOT NULL,
  PRIMARY KEY (download_id, seq)
);
CREATE TABLE IF NOT EXISTS faqs (
  id serial PRIMARY KEY,
  question text NOT NULL,
  answer text NOT NULL,
  position int NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS features (
  id serial PRIMARY KEY,
  title text NOT NULL,
  summary text NOT NULL,
  icon text NOT NULL,
  category text NOT NULL,
  position int NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS help_articles (
  id serial PRIMARY KEY,
  slug text UNIQUE NOT NULL,
  category text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  published boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS services (
  id serial PRIMARY KEY,
  name text NOT NULL,
  price text NOT NULL DEFAULT '',
  summary text NOT NULL DEFAULT '',
  position int NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value text NOT NULL
);
CREATE TABLE IF NOT EXISTS redeem_codes (
  id serial PRIMARY KEY,
  code text UNIQUE NOT NULL,
  plan text NOT NULL REFERENCES plans,
  days int NOT NULL,
  max_uses int NOT NULL DEFAULT 1,
  uses int NOT NULL DEFAULT 0,
  note text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS redemptions (
  code_id int NOT NULL REFERENCES redeem_codes,
  user_id int NOT NULL REFERENCES users ON DELETE CASCADE,
  plan text NOT NULL,
  ends_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (code_id, user_id)
);
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_set boolean NOT NULL DEFAULT true;
CREATE TABLE IF NOT EXISTS nexus_links (
  user_id int PRIMARY KEY REFERENCES users ON DELETE CASCADE,
  nexus_id text UNIQUE NOT NULL,
  token text NOT NULL DEFAULT '',
  username text NOT NULL,
  display_name text NOT NULL,
  avatar text,
  badges jsonb NOT NULL DEFAULT '[]',
  pro_until timestamptz,
  linked_at timestamptz NOT NULL DEFAULT now(),
  synced_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE nexus_links ADD COLUMN IF NOT EXISTS subscription jsonb;
CREATE TABLE IF NOT EXISTS audit_logs (
  id serial PRIMARY KEY,
  actor_id int,
  actor_email text NOT NULL,
  action text NOT NULL,
  target text NOT NULL DEFAULT '',
  ip text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
`;

export async function migrate() {
  const client = await pool.connect();
  try {
    // one instance migrates at a time; a transaction lock also works through connection poolers
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(727274)');
    await client.query(schema);
    await seed(client);
    await client.query('COMMIT');
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}
