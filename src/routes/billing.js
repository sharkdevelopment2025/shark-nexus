// Stripe Checkout and subscriptions. Card details are only ever entered on Stripe's own pages.
import express, { Router } from 'express';
import Stripe from 'stripe';
import { q, one } from '../db.js';
import { html, icon, money, date } from '../lib/html.js';
import { page, csrfField, badge, baseUrl, field } from '../views/layout.js';
import { requireUser, rateLimit } from '../lib/auth.js';
import { accountNav, activeSubscription } from './account.js';
import { getPlans } from './public.js';
import { activeVoucher, redeemCode } from '../lib/codes.js';

let client;
export function stripe() {
  if (!process.env.STRIPE_SECRET_KEY) return null;
  if (!client) {
    // STRIPE_API_BASE is only used by the automated tests to point at a local stand-in
    const base = process.env.STRIPE_API_BASE ? new URL(process.env.STRIPE_API_BASE) : null;
    client = new Stripe(process.env.STRIPE_SECRET_KEY, base ? { host: base.hostname, port: base.port, protocol: base.protocol.slice(0, -1) } : {});
  }
  return client;
}

const webhookSecret = async () => process.env.STRIPE_WEBHOOK_SECRET || (await one("SELECT value FROM settings WHERE key='stripe_webhook_secret'"))?.value;
const EVENTS = ['checkout.session.completed', 'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted', 'invoice.paid', 'invoice.payment_failed'];

export async function stripeStatus() {
  const key = process.env.STRIPE_SECRET_KEY;
  const status = { key: !!key, mode: key?.includes('_live_') ? 'live mode' : 'test mode', webhook: !!(await webhookSecret()), ok: false };
  if (key) {
    try { await stripe().subscriptions.list({ limit: 1 }); status.ok = true; } catch (e) { status.error = e.message; }
  }
  return status;
}

export async function connectWebhook(base) {
  if (!base.startsWith('https://')) throw new Error('The site needs a public https address first.');
  const endpoint = await stripe().webhookEndpoints.create({ url: `${base}/stripe/webhook`, enabled_events: EVENTS });
  await q("INSERT INTO settings VALUES ('stripe_webhook_secret',$1) ON CONFLICT (key) DO UPDATE SET value=$1", [endpoint.secret]);
}

async function productFor(plan) {
  const id = `shark_nexus_${plan.id}`;
  try { await stripe().products.retrieve(id); }
  catch (e) {
    if (e.code !== 'resource_missing') throw e;
    await stripe().products.create({ id, name: plan.name }).catch((err) => { if (err.code !== 'resource_already_exists') throw err; });
  }
  return id;
}

const priceData = async (plan, interval) => ({
  currency: 'gbp', product: await productFor(plan), recurring: { interval },
  unit_amount: interval === 'year' ? plan.annual_pence : plan.monthly_pence,
});

const ts = (seconds) => (seconds ? new Date(seconds * 1000) : null);
const idOf = (v) => (typeof v === 'string' ? v : v?.id);

// Always read the subscription back from Stripe so out-of-order events cannot store stale state.
export async function syncSubscription(subscriptionId) {
  const sub = await stripe().subscriptions.retrieve(subscriptionId);
  const user = await one('SELECT id FROM users WHERE stripe_customer_id=$1', [idOf(sub.customer)]);
  if (!user) return;
  const item = sub.items.data[0];
  const product = idOf(item.price.product) || '';
  const plan = product.startsWith('shark_nexus_') ? product.slice('shark_nexus_'.length) : sub.metadata?.plan || 'pro';
  await q(`INSERT INTO subscriptions (user_id, stripe_subscription_id, plan, billing_interval, status, amount_pence, current_period_end, cancel_at_period_end, canceled_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (stripe_subscription_id) DO UPDATE SET plan=$3, billing_interval=$4, status=$5, amount_pence=$6, current_period_end=$7, cancel_at_period_end=$8, canceled_at=$9, updated_at=now()`,
  [user.id, sub.id, plan, item.price.recurring.interval, sub.status, item.price.unit_amount, ts(item.current_period_end ?? sub.current_period_end), !!(sub.cancel_at_period_end || sub.cancel_at), ts(sub.canceled_at)]);
}

async function recordInvoice(invoice, status) {
  const user = await one('SELECT id FROM users WHERE stripe_customer_id=$1', [idOf(invoice.customer)]);
  if (!user) return;
  const amount = status === 'paid' ? invoice.amount_paid : invoice.amount_due;
  if (!amount) return;
  // a later "failed" delivery must never overwrite a paid invoice
  await q(`INSERT INTO payments (user_id, stripe_invoice_id, amount_pence, currency, status, description, failure_reason, hosted_url)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (stripe_invoice_id) DO UPDATE SET amount_pence=$3, status=$5, failure_reason=$7, hosted_url=$8 WHERE payments.status <> 'paid'`,
  [user.id, invoice.id, amount, invoice.currency, status, invoice.lines?.data?.[0]?.description || 'Shark Nexus subscription',
    status === 'failed' ? invoice.last_finalization_error?.message || 'The card payment did not go through' : null, invoice.hosted_invoice_url || null]);
}

export const webhook = Router();
webhook.post('/stripe/webhook', express.raw({ type: 'application/json', limit: '1mb' }), async (req, res) => {
  const secret = await webhookSecret();
  if (!stripe() || !secret) return res.status(503).send('Stripe is not configured');
  let event;
  try { event = stripe().webhooks.constructEvent(req.body, req.get('stripe-signature'), secret); }
  catch { return res.status(400).send('Invalid signature'); }
  const obj = event.data.object;
  // Handlers are idempotent, so a failed delivery can simply be retried by Stripe.
  if (event.type === 'checkout.session.completed' && obj.subscription) await syncSubscription(idOf(obj.subscription));
  else if (event.type.startsWith('customer.subscription.')) await syncSubscription(obj.id);
  else if (event.type === 'invoice.paid' || event.type === 'invoice.payment_failed') {
    await recordInvoice(obj, event.type === 'invoice.paid' ? 'paid' : 'failed');
    const subId = idOf(obj.parent?.subscription_details?.subscription ?? obj.subscription);
    if (subId) await syncSubscription(subId);
  }
  res.json({ received: true });
});

export const router = Router();

const unavailable = (res, url) => { res.flash('error', 'Online payments are not set up yet. Please check back soon.'); res.redirect(303, url); };
const stripeFailed = (res, e, url) => {
  console.error('stripe:', e.type, e.message);
  res.flash('error', e.type === 'StripeCardError' ? e.message : 'The payment service could not complete that. No change was made.');
  res.redirect(303, url);
};

async function customerFor(user) {
  if (user.stripe_customer_id) return user.stripe_customer_id;
  const c = await stripe().customers.create({ email: user.email, metadata: { user_id: String(user.id) } }, { idempotencyKey: `customer-${user.id}-${new Date(user.created_at).getTime()}` });
  await q('UPDATE users SET stripe_customer_id=$1 WHERE id=$2', [c.id, user.id]);
  return c.id;
}

router.post('/billing/checkout', rateLimit('checkout', 20, 600_000), async (req, res) => {
  const interval = req.body.interval === 'year' ? 'year' : 'month';
  const plan = await one("SELECT * FROM plans WHERE id=$1 AND id<>'free'", [String(req.body.plan)]);
  if (!plan) return res.redirect(303, '/pricing');
  if (!req.user) {
    res.flash('error', 'Create an account or log in to upgrade.');
    return res.redirect(303, '/login?next=%2Fpricing');
  }
  if (!stripe()) return unavailable(res, '/pricing');
  if (await activeSubscription(req.user.id)) {
    res.flash('success', 'You already have a subscription. Change your plan here.');
    return res.redirect(303, '/account/subscription');
  }
  try {
    const customer = await customerFor(req.user);
    // guard against a second subscription when the webhook has not arrived yet
    const existing = await stripe().subscriptions.list({ customer, status: 'active', limit: 1 });
    if (existing.data.length) {
      await syncSubscription(existing.data[0].id);
      return res.redirect(303, '/account/subscription');
    }
    const session = await stripe().checkout.sessions.create({
      mode: 'subscription', customer, client_reference_id: String(req.user.id),
      line_items: [{ quantity: 1, price_data: await priceData(plan, interval) }],
      subscription_data: { metadata: { user_id: String(req.user.id), plan: plan.id } },
      success_url: `${baseUrl(req)}/account/subscription?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl(req)}/pricing`,
    });
    res.redirect(303, session.url);
  } catch (e) { stripeFailed(res, e, '/pricing'); }
});

router.get('/account/subscription', requireUser, async (req, res) => {
  if (req.query.session_id && stripe()) {
    try {
      const s = await stripe().checkout.sessions.retrieve(String(req.query.session_id), { expand: ['invoice'] });
      if (s.client_reference_id === String(req.user.id) && s.status === 'complete' && s.subscription) {
        await syncSubscription(idOf(s.subscription));
        if (s.invoice?.status === 'paid') await recordInvoice(s.invoice, 'paid');
        res.locals.flash = { type: 'success', text: 'Payment received. Your plan is active.' };
      }
    } catch (e) { console.error('stripe: confirm checkout:', e.message); }
  }
  const [sub, plans, voucher] = await Promise.all([activeSubscription(req.user.id), getPlans(), activeVoucher(req.user.id)]);
  const options = plans.filter((p) => p.id !== 'free').flatMap((p) => [['month', p.monthly_pence], ['year', p.annual_pence]].map(([interval, pence]) => ({ p, interval, pence })))
    .filter((o) => sub && !(o.p.id === sub.plan && o.interval === sub.billing_interval));
  page(req, res, {
    title: 'Subscription', noindex: true, side: accountNav(req),
    body: html`<h1>Subscription management</h1>
      ${!stripe() ? html`<p class="notice">${icon('info')} <span>Online payments are not set up yet, so plans cannot be bought or changed.</span></p>` : ''}
      <div class="card"><small class="muted">Current plan</small><h2>${sub?.plan_name || voucher?.plan_name || 'Free'} ${sub ? badge(sub.status) : ''}</h2>
        ${sub ? html`<p>${money(sub.amount_pence)} per ${sub.billing_interval}. ${sub.cancel_at_period_end ? html`<strong>Cancelled: access ends ${date(sub.current_period_end)}.</strong>` : `Renews ${date(sub.current_period_end)}.`}</p>
          ${['past_due', 'unpaid', 'incomplete'].includes(sub.status) ? html`<p class="notice">${icon('triangle-alert')} <span>Your last payment failed. Update your payment method to keep your plan.</span></p>` : ''}
          <div class="actions left">
            <form method="post" action="/billing/portal">${csrfField(res)}<button class="btn ghost">${icon('credit-card')} Update payment method</button></form>
            ${sub.cancel_at_period_end
              ? html`<form method="post" action="/billing/resume">${csrfField(res)}<button class="btn">Resume subscription</button></form>`
              : html`<form method="post" action="/billing/cancel" data-confirm="Cancel at the end of the current billing period?">${csrfField(res)}<button class="btn danger">Cancel subscription</button></form>`}
          </div>`
        : voucher ? html`<p>Free access from a redeem code until ${date(voucher.ends_at)}.</p>`
        : html`<p class="muted">You are on the Free plan.</p><a class="btn" href="/pricing">${icon('gem')} See paid plans</a>`}</div>
      ${sub ? '' : html`<form class="card" method="post" action="/billing/redeem">${csrfField(res)}<h2>Redeem a code</h2>
        ${field('Code', 'code', { required: true, max: 60, placeholder: 'SNX-XXXX-XXXX-XXXX' })}<button class="btn">${icon('gift')} Redeem</button></form>`}
      ${sub && !sub.cancel_at_period_end && ['active', 'trialing'].includes(sub.status) ? html`<h2>Change plan</h2><p class="muted">Changes apply now. Stripe charges or credits the difference for the time left.</p>
        <div class="grid two">${options.map((o) => html`<form class="card" method="post" action="/billing/change" data-confirm="Change to ${o.p.name}, billed per ${o.interval}?">${csrfField(res)}<input type="hidden" name="plan" value="${o.p.id}"><input type="hidden" name="interval" value="${o.interval}">
          <h3>${o.p.name}</h3><p>${money(o.pence)} per ${o.interval}</p><button class="btn ghost">Switch</button></form>`)}</div>` : ''}
      <p><a class="link" href="/account/payments">View payment history ${icon('arrow-right')}</a></p>`,
  });
});

router.post('/billing/redeem', requireUser, rateLimit('redeem', 10, 600_000), async (req, res) => {
  // a paid plan is already running, so keep the code unused for later
  if (await activeSubscription(req.user.id)) res.flash('error', 'You already have a paid subscription. Your code will still work after it ends.');
  else {
    const result = await redeemCode(req.user.id, req.body.code);
    if (result.error) res.flash('error', result.error);
    else res.flash('success', `Code redeemed. You have ${result.planName} until ${date(result.endsAt)}.`);
  }
  res.redirect(303, '/account/subscription');
});

// Shared guard for actions on the signed-in user's own subscription.
const subscriptionAction = (fn) => [requireUser, rateLimit('billing', 20, 600_000), async (req, res) => {
  if (!stripe()) return unavailable(res, '/account/subscription');
  const sub = await activeSubscription(req.user.id);
  if (!sub) return res.redirect(303, '/account/subscription');
  try {
    const message = await fn(req, sub);
    await syncSubscription(sub.stripe_subscription_id);
    res.flash('success', message);
    res.redirect(303, '/account/subscription');
  } catch (e) { stripeFailed(res, e, '/account/subscription'); }
}];

router.post('/billing/cancel', subscriptionAction(async (_req, sub) => {
  await stripe().subscriptions.update(sub.stripe_subscription_id, { cancel_at_period_end: true });
  return 'Your subscription will end at the close of this billing period.';
}));
router.post('/billing/resume', subscriptionAction(async (_req, sub) => {
  await stripe().subscriptions.update(sub.stripe_subscription_id, { cancel_at_period_end: false });
  return 'Your subscription will continue.';
}));
router.post('/billing/change', subscriptionAction(async (req, sub) => {
  const plan = await one("SELECT * FROM plans WHERE id=$1 AND id<>'free'", [String(req.body.plan)]);
  if (!plan) return 'No change made.';
  const current = await stripe().subscriptions.retrieve(sub.stripe_subscription_id);
  await stripe().subscriptions.update(sub.stripe_subscription_id, {
    items: [{ id: current.items.data[0].id, price_data: await priceData(plan, req.body.interval === 'year' ? 'year' : 'month') }],
    proration_behavior: 'always_invoice', payment_behavior: 'error_if_incomplete', metadata: { plan: plan.id },
  });
  return `You are now on ${plan.name}.`;
}));

router.post('/billing/portal', requireUser, async (req, res) => {
  if (!stripe() || !req.user.stripe_customer_id) return unavailable(res, '/account/subscription');
  try {
    const session = await stripe().billingPortal.sessions.create({ customer: req.user.stripe_customer_id, return_url: `${baseUrl(req)}/account/subscription` });
    res.redirect(303, session.url);
  } catch (e) { stripeFailed(res, e, '/account/subscription'); }
});
