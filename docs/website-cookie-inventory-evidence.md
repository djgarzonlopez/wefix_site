# Independent WeFix website — cookie inventory evidence (draft)

Supports FIX-19 and the final privacy/cookie disclosure review. This is
technical evidence about the independent website, not a legal determination.
The incumbent djgl.lol/wefix application is a separate origin and uses its
own authentication. Do not copy its cookie names or lifetimes into the
independent website's inventory as if they were observed here.

## Verified source configuration

The locked dependency is Better Auth 1.7.7. In server/auth.mjs:
- cookiePrefix is wefix; production uses Secure cookies.
- Default attributes: HttpOnly, SameSite=Lax, Path=/; no cross-domain
  cookies configured.
- The server-side session lifetime is seven days, with updateAge one day.
  This is a rolling renewal configuration, not a claim that every session
  has an absolute seven-day maximum.
- Session cookie caching is disabled.
- Google OAuth state is transient; the disposable-image smoke below
  observed its actual cookie name and expiry.
- The optional native email sign-in plugin has 900-second magic-link tokens.
  This is a token lifetime, not a cookie lifetime.

Reference: https://better-auth.com/docs/concepts/cookies and
https://better-auth.com/docs/reference/security.

## Disposable-image CI evidence

The existing production-image acceptance now runs tests/website-cookie-ci.mjs
against the disposable loopback container. It checks that anonymous
landing/legal/help/checkout requests do not create cookies or expand Google
CSP, and exercises the actual Google OAuth initiation endpoint with fixture
credentials. The returned redirect URL is checked but never followed.
Only recognized, short-lived, Secure/HttpOnly, host-only, root-path,
SameSite=Lax state cookies are allowed. A conservative 15-minute bound is
checked; it is not the final inventory duration.

The WEFIX_COOKIE_INVENTORY=PASS log contains names, flags and max-age only;
raw cookie values, OAuth URLs/state, response headers, session IDs and user
data are never printed. This test is intentionally scoped to the disposable
production image, not the live site. A passing run provides observed evidence
of initiation, not proof of completed authentication, renewal or revocation.

### Observed result — 2026-12-16

[PR #59 CI, run 49842806005](https://github.com/mAIstudio-ltd/wefix-website/actions/runs/49842806005), exact head 66f406d569b51a5715244c03cf19b703c35b8ac8:

| Observation | Result |
| --- | --- |
| Anonymous routes tested | No Set-Cookie headers; no Google CSP allowance |
| OAuth state cookie | `__Secure-wefix.state` |
| Max-Age | 300 seconds (5 minutes) |
| Secure / HttpOnly | Both present |
| SameSite | Lax |
| Domain / path | Host-only / root path |

The library's documented session_token name and configured prefix predict
`__Secure-wefix.session_token`, but it was not issued in this initiation-only
test. Confirm its actual name, expiry and renewal on completed login; do
not label it an observed cookie yet. The public cookie draft distinguishes
observed metadata from the remaining acceptance work.

## Remaining inventory acceptance

Use a fresh dedicated test browser and an authorized test account after
the independent site is privately deployed. Observe cookie names, purposes,
domain/path/security attributes, expiry before/after renewal and sign-out.
Record only metadata, never token values or customer identifiers. Confirm
session-cookie issuance, deletion/revocation, OAuth callback cleanup,
optional native email sign-in (when enabled), Stripe browser storage,
and exact consent/GA cookies in isolated Google acceptance.

The source currently keeps checkout recovery identifiers in sessionStorage
(js/billing.js); the retained processing prototype uses request IDs in
sessionStorage (js/app.js). These serve purchase/job recovery, not analytics.
Review the exact keys, scope and cleanup on the active customer journey.
The initial deployed site does not mount the retained processing prototype.

Do not approve or finalize the cookie inventory from this document alone.
The optional analytics proposal and actual Google configuration remain gated
by FIX-19. Include the verified evidence, actual deployed feature set and
legal review when finalizing privacy.html and cookies.html.
