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

## Local runnable candidate

Use the separate Compose project in deploy/sandbox/compose.yaml. It binds only 127.0.0.1:3080 and uses a private, unexposed PostgreSQL service and separate named volume. Do not expose this HTTP Basic-auth runtime via a public reverse proxy or tunnel. Use Stripe CLI test-mode webhook forwarding from the local machine (stripe listen --forward-to http://localhost:3080/api/stripe/webhook); obtain its signing secret before starting the runtime. Never forward live events. Stripe CLI must be authenticated to the intended WeFix test account.

Copy deploy/sandbox/sandbox.env.example to a private file outside Git, set independently generated local credentials and the actual test account/Prices. From the repository root:

    docker compose --env-file "$HOME/.wefix-sandbox.env" -f deploy/sandbox/compose.yaml up --build -d

Visit http://localhost:3080. The synthetic identities are alice and bob; their individual Basic passwords are the lowercase hex HMAC-SHA256 of "wefix-sandbox:alice" or "wefix-sandbox:bob" keyed by WEFIX_SANDBOX_ACCESS_TOKEN. Derive locally with a trusted tool; never paste credentials into chat or logs. Use separate browser profiles for ownership testing. The private metrics endpoint is /metrics with its separate Bearer token. The runtime validates account and Prices at startup, runs the sandbox migrations, starts the worker and stops it before closing the database. It does not import website auth or processing transport.

Stop with docker compose using the same arguments and down (preserves synthetic test evidence). Add -v only when deliberately discarding the sandbox database. No production deployment files or actual Stripe configuration changes. Browser Basic-auth behavior, CLI event forwarding, runtime startup and real database concurrency are not yet verified. Local-only scope intentionally does not implement a public staging service, Google authentication or production ledger integration.
