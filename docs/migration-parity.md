# Hosting-only migration

The original public site must remain unchanged apart from adding the native
Help Centre. Baseline: f28bd9de63bdd8f1ddf7d627ac3785c5fb31ce12, Pages run 49374095232.
The original marketing HTML is retained as a CI fixture and its Git blob
verified. Production index.html differs by two Help Centre links and the
reviewed live-pricing markup. All original copy, upscaling/restoration tabs
and comparison sliders, repair examples, FAQs, waitlist and legacy CTA
destinations are preserved. CSS changes cover responsive navigation and the
live credit-pack cards. js/main.js keeps the original interactions and adds
a public pricing fetch with placeholder fallback. The branded 404 page retains its design and
uses root-relative links compatible with the backend CSP and nested paths.

The first hosting cutover is not the native processing product cutover.
The landing page continues to direct upload CTAs to
https://djgl.lol/wefix and submits the existing waitlist form to
https://djgl.lol/wefix/api/waitlist. Public pack prices come from this
site's /api/pricing, built from WEFIX_CREDIT_PACKAGES (the packs checkout
sells). The landing-page-only CSP permits only that exact existing waitlist
URL; authenticated routes remain same-origin.
Native Better Auth and Help Centre/My Tickets are part of the same website,
with the original header/footer and photo-tool CTA. Google sign-in returns
to My Tickets, not a second photo app. The former native /app redirects
to the existing photo tool; the prototype processing, media and waitlist
API routes are not mounted. The retained prototype is in
server/processing-preview.mjs for a later reviewed migration. The bridge
URL and secret are no longer part of the first release payload. Do not
enable the bridge secret on control merely to migrate the landing page:
its current OAuth cutover behavior can affect the incumbent application. Before a later
processing switch, verify restoration/both and upscaling feature parity,
account continuity, waitlist/early-bird continuity and the reviewed
legal/payment flows.

## Cutover (separate reviewed change)

- Freeze the working incumbent Pages revision before merging/deploying
  this change. Do not freeze the post-PR1 Pages revision, which contains
  backend-only links on a static host.
- Prepare the enrolled server, deploy a reviewed tag privately, verify
  the new website and Help Centre, and exercise the incumbent application
  and waitlist with an approved synthetic test. No production writes from CI.
- Record current apex and www A/AAAA/CNAME, TTL, TLS and redirect behavior
  and the rollback values. Keep MX, DKIM, SPF, DMARC, SES verification and
  reply-domain routing unchanged. Confirm existing site/edge health.
- Agree the prelaunch route/access policy before DNS changes; do not
  activate public native processing or self-service signup beyond the
  approved acceptance scope. Review Help Centre content and legal draft
  placeholders separately. Publish only approved articles.
- Validate the new vhost and TLS using the new destination before
  switching traffic. Apply only the reviewed web DNS records, including
  stale AAAA cleanup if needed; verify both apex and www, HTTPS and
  canonical redirects, original features, help routes and email continuity.
- Retain the original Pages release and rollback DNS values until the
  new host is accepted. Disable Pages/custom domain only after cutover
  and observation. No automatic DNS or Pages settings changes in CI or
  the deployment receiver.

## Automated acceptance

CI checks original HTML and JavaScript identity, static assets over HTTP, branded 404 and private-file denial, and real Chromium interactions at desktop and mobile widths. The browser intercepts the old waitlist URL to test consent, failure and success without creating real records. A CI-only fetch fixture supplies a published and draft Chatwoot article to the production container, proving the new Help Centre, search, draft denial and anonymous My Tickets redirect. It is not in the production image or deployed configuration. Mock-provider tests do not establish live legacy app availability, real waitlist delivery, OAuth or actual Chatwoot permissions.
