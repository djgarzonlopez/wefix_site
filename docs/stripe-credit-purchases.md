# WeFix credit purchases — unmounted foundation

The first hosting release retains the incumbent restoration-capable photo tool and Help Centre. This module is deliberately not mounted, does not schedule a background worker, and does not change the protected deployment payload or public site. No payment is accepted by this change.

## Configuration for later commerce activation

Use dedicated WeFix Stripe account keys (test first); do not use another RT product's credentials. Required future configuration:

- STRIPE_MODE: test or live.
- STRIPE_ACCOUNT_ID: expected dedicated acct_ identifier; verified using GET /v1/account.
- STRIPE_SECRET_KEY: dedicated sk_ or appropriately scoped rk_ key.
- STRIPE_PUBLISHABLE_KEY: same mode and account, pk_ key.
- STRIPE_WEBHOOK_SECRET: dedicated endpoint signing secret.
- WEFIX_CREDIT_PACKAGES: reviewed JSON catalogue, each entry exactly {id,price,credits,amount,currency}; amount is in the currency's minor unit. No approved packages exist yet; do not use example prices in live.
- MAI_WEFIX_CONTROL_URL, MAI_WEFIX_SERVICE_SECRET and independently generated MAI_WEFIX_CREDIT_SECRET: existing processing provisioning and separate grant transport.

Stripe API version 2026-06-24.dahlia and browser https://js.stripe.com/dahlia/stripe.js follow the existing RT implementation. Checkout Sessions use mode=payment, ui_mode=elements and explicit card payment methods. The product owns the final quote and return context; no recurring charge or saved-card flow is introduced.

## Persistence and fulfilment

The additive migration runs with existing auth migrations. A durable website purchase UUID binds authenticated account, stable subject, package, price, amount, credits and Stripe account/mode. Retry the same logical attempt with the same UUID and Stripe idempotency key; never blindly recreate a lost session outside the provider key retention window. Verify the actual account and Price before creating a Session. Signed webhook verification operates on raw bytes, with timestamp tolerance. Reconciliation fetches the provider Session and line items; only a complete paid exact-match Session can transition pending to paid. The paid row is the durable fulfilment queue. A leased retry calls mAIstudio's independent grant endpoint with the same purchase UUID and fresh transport nonce. The mAIstudio receipt is authoritative for allocation. Browser success is never payment proof. No competing balance is stored here.

## Remaining activation gates

Before any route is mounted, finish native processing identity continuity (including incumbent photo tool), decide package amounts/currencies/tax and refund/dispute/consumed-credit policy, and implement authenticated checkout and owner-scoped return/history routes, raw-body webhook route, durable scheduled retry and pending-session reconciliation, checkout attempt reuse/expiry/rate limits, safe worker shutdown, monitoring, retention/account deletion, and dedicated config delivery through the tagged deployment receiver. Verify restricted key access, account/mode consistency, runtime configuration, no secret logging, route-scoped CSP, effective browser Stripe.js/Elements actions, accessible error recovery, exact charge display and sandbox card/decline/3DS/duplicate/lost-response tests. No production payment activation until refund and dispute handling is accepted; this foundation only grants credits and does not implement refund automation. Existing hosting-only release is unaffected.

## Checkout API candidate

The unmounted server/billing-preview.mjs candidate supports test mode only. It registers authenticated package catalogue, checkout creation, owner-scoped status/history and same-origin return reconciliation, plus the raw signed /api/stripe/webhook route. The customer never supplies price, amount, credits, account or mode. History exposes only purchase ID, package ID, credit count, amount, currency, state and creation date. Return reconciliation verifies ownership locally before Stripe access and again against the provider purchase reference. A webhook acknowledges successful reconciliation or irrelevant events; transient failures return 503 for Stripe retry. No route registration, worker scheduling, credential provisioning, live payment or deployment changes. Next: Checkout Elements UI, durable pending and paid reconciliation, admission limits, refund/dispute handling and sandbox acceptance. History is currently limited to the latest 50 records; pagination remains outstanding.

## Embedded checkout candidate

Authenticated /billing/checkout and /billing/return documents use the named Dahlia SDK, WeFix CSS tokens, server quote and provider total verification before confirmation. Wallets explicitly disabled for this first card-only candidate. A per-tab sessionStorage purchase reference (not a client secret) preserves an interrupted attempt; ambiguous confirmation requires server reconciliation rather than initiating another payment. The account CTA is exposed only when the unmounted native preview explicitly enables billing. CSP is scoped to the checkout documents; actual effective edge CSP and 3DS must be verified in deployed sandbox. Decline recovery, cross-tab/re-login attempt management, Stripe currency minor-unit exceptions, automatic polling and fulfilment, pending expiry, history/receipt UI, admission limits and refund/dispute handling remain activation gates. No live payments or approved package pricing. No public mount or deployment changes.

## Automatic reconciliation candidate

The explicitly started sandbox-only billing worker alternates paid credit fulfilment and pending known-session reconciliation in bounded batches (10 pairs per cycle, 15-second idle interval). Both queues use durable PostgreSQL leases and attempt fencing; stop waits for the current operation before shutdown. Pending recovery retrieves the persisted Session and exact line items; it never creates a new Checkout Session. Verified unpaid expired Sessions enter the expired state and can no longer be resumed. Pending known Sessions retry in two minutes, transient errors in five minutes; paid allocation retries retain their existing five-minute delay. A browser or webhook may reconcile concurrently without overwriting a terminal state. Sessions lost before persistence still rely on signed webhook or original checkout retry; no automatic recovery of missing session IDs is claimed. No worker starts from server/index.mjs, no live mode or deployment changes. Refund/dispute review, missing-session recovery, bounded retry escalation and operational telemetry, real database concurrency and sandbox acceptance remain required before activation. Never use a test worker against the live credit ledger: isolated sandbox processing/credit credentials and customer data must be verified before wiring the worker.

## Self-service purchase history candidate

The authenticated /billing/history document shows up to 50 owner-scoped purchases, with separate pending, paid, fulfilled, expired and review states. Explicit same-origin status refresh reconciles a known pending session without creating a checkout. Receipts are fetched on demand from the stored PaymentIntent with expanded latest_charge; account, mode, purchase reference, charge ownership, amount, currency and succeeded status must match. Only a validated HTTPS pay.stripe.com/receipts/ link is returned via authenticated no-store redirect; no receipt URL is included in bulk history. This is a Stripe payment receipt, not a tax invoice. No provider email delivery is assumed. EUR/USD/GBP/CAD/AUD use two decimal places; other currencies display canonical minor units until approved currency formatting is implemented. No public mount or live activation. Pagination, API admission limits, actual receipt URL/browser acceptance, refund/dispute state reconciliation and tax invoice requirements remain launch gates.
