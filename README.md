# Shark Nexus
Website, accounts, admin panel and Stripe subscriptions for Shark Gaming Technologies.

## Run locally
    docker compose up -d
    cp .env.example .env   # set ADMIN_SETUP_CODE
    npm install && npm run dev
    npm test

## Production variables
- `DATABASE_URL` (Postgres)
- `ADMIN_SETUP_CODE`: open `/admin-setup` once to create the owner account
- `STRIPE_SECRET_KEY`: then use Admin > Payments > Set up Stripe webhook
- Optional: `STRIPE_WEBHOOK_SECRET`, `APP_URL` (custom domain), `MAX_INSTALLER_MB`
- Optional: `NEXUS_APP_URL` (default `https://app.sharknexus.co.uk`), the app server behind "Log in with Shark Nexus". It must allow this website's address: `https://www.sharknexus.co.uk` and `https://sharknexus.co.uk` by default, or `WEBSITE_URL` in the app server's `server.env`.

Installers uploaded in the admin panel are stored in Postgres.

## Deploy on Vercel
1. Import the repository into Vercel (no build settings needed).
2. Add a hosted Postgres (Neon, Supabase or another) and set `DATABASE_URL` (`POSTGRES_URL` also works; use the pooled URL).
3. Set `ADMIN_SETUP_CODE`, `STRIPE_SECRET_KEY` and, with a custom domain, `APP_URL`. Redeploy.

Differences on Vercel: installers are added by URL (request size limit), and login rate limits count per function instance.
