# WeFix credit purchases — current implementation

The website runtime mounts one-time Stripe credit purchases and starts the billing worker. The first hosting release admits only the dedicated WeFix Stripe test account and synthetic local allocation receipts. The incumbent photo tool remains unchanged. This is implemented code, not evidence that the website or payments have been deployed. Follow [tagged deployment](tagged-deployment.md) and [test-mode acceptance](stripe-sandbox-uat.md) before admitting the public checkout.

## Configuration and trust boundary

The protected GitHub production environment supplies STRIPE_MODE, STRIPE_ACCOUNT_ID, STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET and WEFIX_CREDIT_PACKAGES. The catalogue consists of exact id, price, credits, amount and currency entries; amounts are in the currency's minor unit. Runtime admission matches the deployment currency allowlist (EUR, USD, GBP, CAD, AUD), rejects coercion and oversized catalogues, and bounds decoded provider JSON responses at 4 MiB. The service verifies the provider account and active one-time Price before creation. Only test fixtures are currently approved. The root-owned deployment receiver admits test mode and the dedicated account; changing an environment variable alone cannot enable live payments.

The browser uses Stripe.js Dahlia and Checkout Sessions with mode=payment, ui_mode=elements and explicit card payment methods, following the RT integration contract. Server requests pin Stripe API version 2026-06-24.dahlia. Wallets are disabled for the first card-only implementation. No raw card data, recurring payment, saved-card opt-in, tax calculation or automatic refund is introduced.

## Persistence and identity

Additive auth migrations create purchase, Stripe Customer, checkout limit, risk event/observation, durable webhook inbox and synthetic credit receipt tables. The local purchase UUID binds authenticated user, stable Google subject, account/mode, package, Price, credits, currency and amount. New purchases attach a persisted Stripe Customer scoped to local user, subject, Stripe account and mode. Creation uses an opaque UUID reference and stable provider idempotency key with the original email snapshot. The existing Customer's account/mode/reference is verified; unknown creation is never blindly repeated after 23 hours. Legacy email-only reservations preserve their original provider parameters. Customer email updates and financial data retention/erasure require a reviewed lifecycle.

One pending or paid reservation per user/account/mode is admitted under a PostgreSQL advisory lock. Checkout creation, authenticated return, recovery, cancellation and provider receipt retrieval share a durable ten-attempt-per-minute user/account/mode budget. Exhaustion returns 429 with a bounded Retry-After hint; local status and history reads do not consume provider budget. The browser only requests package ID and purchase UUID; the server chooses price, amount, credits, account and mode. Its sessionStorage contains the attempt reference scoped to the current identity/account/mode, not a Stripe client secret.

## State model and recovery

| State | Meaning |
| --- | --- |
| pending | Reserved, no local verified payment yet; may have an open or unresolved provider Session |
| paid | Authoritative paid Session and line items verified; durable credit fulfilment queue |
| fulfilled | Matching idempotent allocation receipt obtained |
| expired | Affirmatively unpaid provider expiry, or a new tracked reservation proven never to have begun remote creation |
| review | Refund/dispute evidence or allocation reversal requires operational review; no automatic release |

Before Stripe Session creation, persist a remote-create marker. Concurrent cancellation may atomically close a new reservation only if that marker is absent. A stable purchase idempotency key protects retry within the 23-hour cutoff. If Session creation succeeded but the binding was lost, search only the attached Customer from reservation creation (120-second skew allowance) across at most five pages of 100 results. Exact purchase reference, mode, amount, currency and Customer must match; duplicates or incomplete evidence fail closed. Background reconciliation discovers existing Sessions only, never creates them. Verified unpaid expiry can bind a previously unbound Session.

Customers can resume or cancel through checkout/history. An open unpaid Session is expired with a stable expiry key; the service re-reads provider state even after a lost response. If payment completed first, reconcile and fulfil instead of refunding. Older ambiguous reservations without sufficient evidence stay unresolved for operator review. The browser verifies the provider total and handles errors without blindly initiating a new purchase. After a verified payment or unresolved non-resumable attempt, the visible checkout page observes the existing purchase through at most nine owner-scoped read-only status requests (88 seconds of scheduled delays, plus bounded request duration). It never creates or confirms a payment automatically or repeats provider reconciliation. Hidden tabs pause and page exit stops polling; explicit status checks remain available. Only verified fulfilment offers a fresh purchase, and test-mode copy distinguishes synthetic receipts from real spendable credits.

## APIs and authoritative payment

Authenticated documents: /billing/checkout, /billing/return and /billing/history. Authenticated API routes: package catalogue, checkout creation, outstanding purchase, owner-scoped status/history, recovery, cancellation, refresh, return and receipt. Browser mutations require exact origin and JSON contracts; owner scope is checked before provider I/O. History returns up to 50 records per page, newest first, with an owner/account/mode-scoped purchase UUID cursor. PostgreSQL resolves the cursor's original timestamp and UUID without truncating timestamp precision. The customer can load older pages or refresh from the beginning. Test history explicitly distinguishes synthetic receipts from spendable credits. The receipt route validates the succeeded PaymentIntent, attached Customer and Charge and redirects only to the HTTPS pay.stripe.com/receipts/ path. No receipt URL is included in bulk history; a payment receipt is not a tax invoice, and no provider email delivery is assumed. EUR/USD/GBP/CAD/AUD use two decimal places; other currency formatting requires review.

The signed /api/stripe/webhook route consumes raw bytes with timestamp tolerance. It handles Checkout completion/expiry and refund/dispute events listed in the [UAT runbook](stripe-sandbox-uat.md). Allowlisted event references are persisted in the account/mode-scoped inbox before returning HTTP success. The inbox retains the event ID, event type and bounded Session/Charge/PaymentIntent references, not raw payloads or customer data. Duplicate deliveries must agree with the immutable stored reference. Admission failure returns 503 for Stripe retry; invalid signatures or malformed references return 400. The worker processes admitted events against provider state, never trusting a successful HTTP response as payment proof. A complete paid exact-match Session and its single Price/quantity/amount line item must agree with the stored reservation before the pending-to-paid transition. Browser success is never sufficient. The immutable first verified payment timestamp is not reset by retries.

## Fulfilment and independent risk checks

The worker is explicitly started by the website runtime, handles admitted webhook events before paid allocation, pending reconciliation and fulfilled risk checks with bounded batches (up to 10 iterations, 15-second idle interval) and fenced PostgreSQL leases. Shutdown waits for the current operation. Known pending Sessions recheck after two minutes; unbound discovery retries are bounded, and transient errors retry after five minutes. Paid allocations retry with the same purchase UUID. Test allocation uses a separate synthetic receipt table, never the processing bridge or remote grant. Webhook leases are fenced by attempt; completed processing is recorded separately from receipt. Provider/processing failures are retried after 5 minutes, then 15 minutes after three attempts and hourly after six attempts. Events are not automatically discarded. Replays after an interrupted completion remain safe through idempotent purchase transitions and risk receipts. Nullable risk-event PaymentIntents are resolved through the exact authoritative Charge. Processed minimal inbox references remain retained pending the approved financial retention policy.

Live allocation code requires reviewed MAI_WEFIX_CONTROL_URL, MAI_WEFIX_SERVICE_SECRET and an independent MAI_WEFIX_CREDIT_SECRET. The mAIstudio grant endpoint is authoritative for the real ledger; the website does not hold a competing balance. This transport is not enabled by the first hosting deployment.

Before credit fulfilment, verify the PaymentIntent, succeeded Charge, account/mode, amount, currency, reference and attached Customer. Positive charge refund/dispute indicators cause review. Otherwise read the bounded historical refund and dispute lists for the exact verified Charge. Any matching history, including a failed refund or closed dispute, is review evidence. Malformed or unavailable provider evidence prevents new allocation and is retried. Signed risk events atomically record minimal evidence and transition to review; duplicate event IDs do not duplicate records.

Fulfilled purchases are independently rechecked daily; failed reads retry after five minutes without moving the last successful check timestamp. This can catch missed webhook events. The daily scan is a preliminary low-volume cadence; capacity and retention must be reviewed. No provider refund/dispute mutation, automatic credit reversal or review release. A refund may race an external grant: there is no distributed transaction, and review is not proof of reversal. Commercial/legal treatment of partial refunds and consumed credits is not decided.

## Monitoring and acceptance

The private authenticated metrics endpoint exposes bounded aggregate operations, purchase-state counts/ages, worker heartbeat and cycle health, risk backlog/age, webhook inbox backlog/age and snapshot health. Labels separate hosting environment from payment mode; no customer IDs or payment IDs are exported. Missing/failed snapshots must not look like zero backlog. The versioned Grafana dashboard and rules in deploy/observability have been provisioned; the twelve rules remain paused pending deployed test ingestion and routing acceptance.

The read-only operator command server/billing-acceptance.mjs verifies the dedicated test account/catalogue or an individual purchase with independent provider proof and local synthetic receipt evidence. It does not repair state, issue charges or expose provider identifiers. Run it only on an admitted test-mode website container as documented in the UAT runbook.

## Remaining activation gates

- Actual host deployment, canonical DNS/TLS/route admission, backup/restore and real Google callback, effective CSP, Stripe.js confirmation including 3DS, test webhook delivery, receipts and isolation.
- Native photo application identity continuity and approved mAIstudio live credit bridge integration, including independent service/credit credential admission.
- Commercial package pricing/currencies, tax and financial retention/erasure, refund/dispute/consumed-credit policy and manual review resolution.
- Deployed monitoring and alert acceptance, live provider/account validation, reviewed live-mode deployment receiver and configuration change, and explicit launch approval.

See Git history for the superseded candidate-stage implementation notes. The local-only disposable sandbox remains available for development; it is not the selected hosting architecture.
