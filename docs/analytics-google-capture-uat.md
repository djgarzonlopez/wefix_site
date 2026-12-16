# FIX-55 — Isolated real Google script capture UAT

The automated CI browser uses mocked GTM. This operator-only tool complements
it by loading actual Google scripts from an explicitly reviewed test container,
while capturing (not forwarding) its measurement requests. It does not open
the production gate or deploy a website. Do not use a container or measurement
ID connected to production, including either mAIstudio or WeFix production
properties. The tool rejects the two known production GTM IDs; independently
verify the test GA4 property and all container destinations before running.

## Prerequisites

- A separate, reviewed Google Tag Manager test container and test GA4 web stream
  configured according to gtm-workspace-setup.md, using native consent tags.
- An authorised operator and explicit approval to download test Google code.
  CI never runs this script or calls Google.
- A trusted Node 22+ checkout of the reviewed source and disposable Playwright
  1.58.2/Chromium installation, as in the repository's CI setup. Set
  WEFIX_BROWSER_PACKAGE to the disposable installation's package.json.

Run (replace both example IDs with the separate test IDs):

    node tests/analytics-google-uat.mjs I_APPROVE_TEST_CONTAINER_CAPTURE_ONLY GTM-TESTID G-TESTID

The real website origin is simulated by Playwright routing: the exact landing
and privacy HTML, application JS, consent renderer and CSP are local; waitlist
and incumbent navigation are intercepted. No real signup, upload, checkout,
support or payment occurs. Only exact test GTM and GA4 script endpoints are
fetched. Google redirects, unexpected origins and WebSockets fail closed.
Every recognized GA collection request is inspected and answered with a
synthetic 204; no hit is forwarded. Only event names and counts are printed.
No production credentials, cookies, user data or customer account are used.

Checks: before-consent and rejection, one manual page view, successful vs failed
waitlist, trusted upload CTA intent, measurement destination and canonical
page context, unexpected event/parameter/fixture leakage, privacy-page
withdrawal and blocked query/fragment/private routes. A CTA test prevents
navigation after the real listener; it does not prove delivery when navigating.
The validator is deliberately conservative; unexpected Google transport
formats require investigation rather than blindly weakening the checks.

This does not prove delivery to GA4 or actual reporting. It also does not
prove in-flight/active-tab withdrawal behaviour with live Google code.
Complete actual native-template editor tests, consent/network inspection
(including active-tab and storage failures), isolated test DebugView and
privacy approval before publication. Do not enable production policy merely
to run UAT. This tool has not yet been executed against a real test container.

Before downloading any Google scripts, generate and review the test workspace
with the same explicit test IDs using the --test-container commands in
gtm-workspace-setup.md. Keep the redacted review report with the test evidence.
An offline comparison alone is not approval; manually review the test
property, permissions, native tags and destinations before running UAT.
