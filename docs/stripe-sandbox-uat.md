# Stripe sandbox admission and UAT

This is a non-production candidate, not an instruction to enable billing on the public website. Use a disposable separate website database, separate origin, synthetic accounts, dedicated WeFix Stripe test credentials and approved test-only Prices. Do not copy production data or secrets. Do not install the production processing bridge, credit allocation or erasure credentials in this environment. No Google or email provider changes are required by the billing code; the sandbox host must provide a separately reviewed verified synthetic identity middleware.

## Admission checklist

- Confirm the expected WeFix Stripe account ID using GET /v1/account; verify all test Prices, currency, amount and credit counts before exposing the catalogue.
- Configure STRIPE_MODE=test, STRIPE_ACCOUNT_ID, STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY, STRIPE_WEBHOOK_SECRET and WEFIX_CREDIT_PACKAGES. Store secrets outside Git; never paste credentials into tickets or logs.
- Run the existing purchase and account-deletion schema migrations plus migrateSandboxCredits against the disposable database only.
- Compose billingCandidate, registerBillingPreview and billingWorker explicitly in a separately reviewed sandbox runtime. Use exact-origin checking, verified synthetic users, no-store responses, bounded request/DB timeouts and the raw webhook before JSON middleware.
- Append billingCandidate.exposition() to an authenticated private scrape endpoint. Match the collector environment to the sandbox dashboard.
- Register only the test webhook for the sandbox origin, with the Checkout completion/expiry and refund/dispute event types documented in the purchase design.
- Synthetic receipts are not real credits. This candidate contains no remote grant or processing transport. Do not mount the native photo tool against production services from this environment.
- Check effective edge CSP and Stripe.js Dahlia before testing cards. Do not enter real card data.

## Acceptance matrix

| Case | Expected result |
| --- | --- |
| Successful test card | Verified paid purchase; exactly one synthetic credit receipt; fulfilled state |
| 3DS challenge succeeds | Return or webhook reconciles; one receipt |
| 3DS cancelled or declined card | No credit receipt; no false success; recovery UX to be accepted |
| Browser closed after payment | Webhook or known-session reconciliation fulfils |
| Duplicate webhook | Same purchase; one synthetic receipt |
| Worker interrupted after receipt | Retry returns the same receipt and completes fulfilment |
| Foreign purchase or receipt ID | 404 without provider lookup |
| Wrong amount, Price, currency or mode | Fail closed; no allocation |
| Refund before fulfilment | Review; no new allocation |
| Refund after fulfilment | Review; synthetic receipt preserved pending policy |
| Partial refund or dispute | Review; no automatic deduction or refund |
| Unpaid expiry | Expired; no allocation |
| Database unavailable | No false empty backlog; snapshot health fails |
| Missing persisted session ID | Verify webhook/original attempt recovery; no blind new session |
| Cross-tab and repeated checkout | Verify no duplicate charges; unresolved admission controls block production |
| Test key replaced by live key | Candidate refuses startup |

Record evidence using purchase references in restricted test records, not public logs. All acceptance items are unexecuted until a sandbox is actually deployed. Real mAIstudio ledger integration requires a separate isolated control instance and separate contract testing; this synthetic adapter deliberately does not validate the remote HMAC or real processing-credit balance.

## Remaining work

Separate sandbox runtime and deployment admission, DB-backed checkout limits and attempt recovery, explicit Stripe catalogue approval, webhook/worker wiring, effective CSP, real database concurrency tests, refund/dispute recovery and review resolution, and production financial/retention policy. The existing hosting-only deployment stays unchanged.
