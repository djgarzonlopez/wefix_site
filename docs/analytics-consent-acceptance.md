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
