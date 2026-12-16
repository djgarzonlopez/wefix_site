# FIX-55 — Consent acceptance and withdrawal

The source-level approval gate is unchanged and remains false. The privacy
page now provides a first-party preference control when the policy is approved
and a valid GTM container is configured. It never loads Google code. Existing
footer privacy links provide a route back to the control, including from the
server-rendered Help Centre. No tracking is added to support, auth or billing.

The withdrawal flow stops application event collection immediately, attempts
to persist rejection, expires a previous grant if the write fails, removes
known GA cookies and reconciles other tabs. If browser storage prevents both
saving and deleting the grant, the current document stops emitting application
events and displays an error. Persistent revocation cannot be guaranteed in
that case; real Google runtime behavior and storage failure must be reviewed
before activation. Periodic checks in active documents complement focus,
pageshow and BroadcastChannel reconciliation.

CI has two separate boundaries:
- Isolated Playwright browser with exact WeFix HTML, local assets, actual
  consent renderer/CSP, simulated GTM script and waitlist endpoint. Every
  request is intercepted; no external Google service is contacted. Tests
  cover disabled policy, reject, accept, successful/failed waitlist, privacy
  preference withdrawal across tabs, removal of GA cookies, query/fragment
  URLs and a private page.
- Existing final production image parity/HTTP tests run with a configured
  GTM ID and closed policy gate. No analytics CSP exceptions or markup may
  appear, even with the container ID configured.

These checks do not replace real container acceptance, particularly tag
sequencing, exact Google payloads and in-flight requests during withdrawal.
Before enabling, agree FIX-19, replace the draft privacy policy's no-analytics
statement with approved accurate disclosure, confirm cookie retention and
review the actual GTM workspace. Do not loosen production CSP for preview.

The native GTM consent template now lives in deploy/analytics/consent-template.js.
Both native initialization and withdrawal instances are mandatory. The
browser no longer queues an analytics grant: the template reads the current
literal cookie to decide consent. Withdrawal explicitly denies even when
the cookie could not be written. The Node VM regression test exercises the
exact template source with mocked sandbox APIs, not Google's interpreter.
Verify actual template permissions, tag order and requests in the isolated
Google workspace before activation.

## Navigation and denied-storage edge cases

The only allowed landing fragments are the exact built-in section anchors
(main, top, what, examples, how, pricing, waitlist, faq). They are public
navigation, never sent as page context. The canonical page location stays
https://wefix.pics/; arbitrary/encoded fragments and all queries remain
blocked. If a running document changes to an unsafe URL, stop application
events, deny consent and reload so the Google runtime is removed. Native
tag payloads still require validation; this cannot prevent every in-flight
request at the instant a URL or preference changes.

Cookie getter/setter exceptions fail closed. Explicit withdrawal is
broadcast to other tabs even if the cookie cannot be changed; those tabs
stop their runtime/event interface and do not reload into a stale grant.
A fresh document may still see a persisted accepted cookie when the browser
refuses both saving and deletion. The user must resolve storage and reject
again; no extra unapproved persistent storage is introduced.

Browser CI now covers the ordinary waitlist anchor, an unsafe same-document
fragment change, and two-tab withdrawal when the preference writes throw.

## Cookie policy page

The new /cookies.html route follows the same preference-only renderer as
/privacy.html. Both remain tracking-free, including for accepted preferences.
When FIX-19 is not approved, the original checked-in legal HTML is served
without analytics markup or any Google CSP allowance. The browser test
exercises disabled-policy parity and withdrawal from /cookies.html.
Both draft policies now describe the dormant/proposed analytics state
consistently. Neither the necessary-cookie inventory nor the final legal
copy is approved; reconcile Better Auth, incumbent tool cookies, actual
Google behavior and all remaining placeholders before activation.

## Dormant final-image boundary

The disposable final production image now verifies that NODE_ENV is
production and the intended GTM ID is present, then tests 17 actual routes
with five synthetic preference-header variants (85 HTTP responses). This
includes valid accepted and rejected cookies, duplicate/conflicting cookies,
no cookie and unknown values; public landing/legal/help pages, sensitive
auth/support/payment routes, and the still-disabled native processing
route. It follows no redirect and never contacts the live website or
Google. No response may expand Google CSP, render analytics script/consent
markup or set an analytics cookie. The ordinary route status/redirect
contracts must remain intact.

This is specifically a closed-policy acceptance test. A future separately
approved activation PR must revise eligible-route expectations explicitly
while retaining the sensitive-route and rejection/invalid-consent checks.
The intercepted browser suite still covers the hypothetical approved mode;
real Google payload/withdrawal behavior is a separate acceptance gate.
