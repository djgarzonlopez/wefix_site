# WeFix support and observability acceptance

Status: NOT RUN. Source/CI acceptance is not live provider acceptance.
Record UTC date, tester, exact website tag/SHA, control revision, collector revisions,
environment, result (PASS/FAIL/BLOCKED/N/A), and sanitized evidence per check.
Use two consenting dedicated test customers A and B, synthetic photos, and
clearly labelled UAT tickets. Do not copy tokens, cookies, emails, raw provider
responses, customer images or message bodies into Jira or Grafana.

## A. Private hosting release (before public cutover)

Follow [tagged-deployment.md](tagged-deployment.md) and
[production-cutover.md](production-cutover.md). Require exact-head green CI,
host enrolment, backups/restore evidence, protected runtime configuration and
a verified private release. Do not create a tag, alter ingress, activate the
control bridge or publish articles as part of this checklist.

| ID | Check | Pass criteria |
|---|---|---|
| A01 | Release identity | Private /health/ready reports exact approved tag/SHA; existing mAIstudio site unaffected. |
| A02 | Public route parity | Marketing, waitlist, help, articles and /app redirect preserve incumbent behaviour; native processing APIs remain denied. |
| A03 | Provider admission | Verify David's actual Chatwoot memberships, account 5/API inbox 9, email inbox 8 unchanged, exact credential marker and approved published articles. |
| A04 | Private endpoints | Anonymous metrics/drain requests denied; external ingress must not expose metrics, drain or private readiness endpoints. |
| A05 | Browser parity | Desktop/mobile help search, guides, related articles, My Tickets and contextual sign-in continuation pass image CI. |

## B. Authenticated support acceptance

Use an approved HTTPS test access route with the exact configured OAuth origin
and callback; do not bypass the public cutover gates to obtain it. Use separate
browser profiles. Confirm no secrets are visible in browser output or evidence.

| ID | Check | Pass criteria |
|---|---|---|
| B01 | Google sign-in | A and B sign in with distinct external Google accounts; callback completes, secure session cookie, no admin/operator access; generic My Tickets entry returns to My Tickets. |
| B02 | Contextual sign-in | Open /help/conversations/new?reference=550e8400-e29b-41d4-a716-446655440000 while signed out; after actual Google callback the optional reference is populated. This synthetic UUID is not expected in Loki. Cancel/retry retains it. |
| B03 | Ticket creation | A submits a labelled test ticket with reference; exact reference appears once as customer-provided diagnostic hint in initial public message in account 5/inbox 9. A sees the created conversation in My Tickets. |
| B04 | Agent reply | Agent replies publicly and adds a separate private note. A sees public reply only; private note and attachments not exposed. |
| B05 | Customer reply and status | A replies, resolves and reopens; provider and website reflect correct state. Refresh does not duplicate submission. |
| B06 | Cross-user isolation | B cannot list A's ticket, access its direct URL, reply or change status. Verify no provider mutation. Repeat A against B; test foreign inbox fixture with operator-approved synthetic data. |
| B07 | Session and request guards | Sign out/expiry denies private views; missing/wrong CSRF and foreign Origin reject mutations; invalid reference rejected or dropped as designed. |
| B08 | Failure recovery | On an isolated fixture, unavailable Chatwoot yields friendly error/reference, never provider details. Do not deliberately break live provider connectivity. |

## C. Collector admission and correlation

Reconcile both website collectors from the same accepted release directory
using the existing separate Compose projects, after operator admission.
The shared control collector has its own lifecycle; coordinate with David.
Verify the actual environment labels: dashboards currently select production;
prelaunch samples must be inspected with an explicit prelaunch selector,
not relabelled as production. No silent environment fallback.

| ID | Check | Pass criteria |
|---|---|---|
| C01 | Website scrape | up=1 for wefix-website, expected bounded metrics, no private labels. |
| C02 | Collector health | up=1 for wefix-log-collector; recent completed cycle; accepted/empty outcomes advance; no sustained unexpected failure outcomes. |
| C03 | Reference lookup | Make a harmless instrumented help request; capture X-Request-ID and UTC time. Search exact UUID in WeFix Request logs and failures (or equivalent environment-specific Explore query). Matching sanitized operation/status/duration/reference appears; request ID is not a stream label. |
| C04 | Ticket correlation | Submit a labelled test ticket with the real C03 reference; operator finds matching diagnostic record. This proves correlation, not an actual processing failure. |
| C05 | Processing metrics | Shared generation scrape reports all eight WeFix workload cohorts and nine refund outcome series, including zero values; confirm one authoritative snapshot before using summed totals. |
| C06 | Privacy and absence | No customer identifiers, photo content, secrets or free-text errors in telemetry. No data remains unknown, not zero. |

Use the [website overview](https://maistudio.grafana.net/d/wefix-website-overview),
[request logs](https://maistudio.grafana.net/d/wefix-website-logs) and
[processing dashboard](https://maistudio.grafana.net/d/wefix-processing).
Do not generate real production faults to force alerts. Validate firing/recovery
using isolated test data or a dedicated non-production test rule and approved
notification receiver. Review all eleven WeFix rules, their routing, no-data
semantics and thresholds before unpausing approved production rules.
Record acknowledgement and recovery evidence; a normal paused rule is not a pass.

## D. Native processing cutover (separate gate)

Blocked until the processing/auth migration is approved and deployed.
Test account continuity, upload/restore/upscale/colourisation, job cancellation,
download, credit history and correct refunds with dedicated test accounts.
Exercise native error links, actual failed-job correlation, ownership and media
denial. Do not assume hosting-only deployment activates these routes or use
Stripe test purchases as evidence of real processing credit grants.
Preserve existing POC users, photos, credits and waitlist until migration is
accepted. Follow the separate payment and account deletion acceptance gates.

## Exit criteria

A–C must pass for the relevant hosting/support and monitoring scope before
claiming live acceptance. D is separate and must pass before claiming native
processing acceptance. Any FAIL/BLOCKED remains explicit; no automatic public
cutover or alert activation. Record evidence in the existing FIX launch
tickets named in tagged-deployment.md. Retain or remove labelled UAT tickets
only under the approved support retention policy.
