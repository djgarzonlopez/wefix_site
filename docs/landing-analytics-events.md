# FIX-55 — Landing funnel instrumentation

The existing policy gate remains false. These events cannot load Google or
persist consent; the listeners are installed only by the gated consent module.
Both events use the existing consent-aware allowlist, with no arbitrary fields,
URLs, email, photo data, user identifiers or error text.

| Event | Definition | Limitation |
| --- | --- | --- |
| photo_tool_open_requested | Trusted primary click on existing upload CTA to incumbent photo tool | Intent, not successful arrival or upload; navigation can interrupt delivery |
| waitlist_joined | Existing waitlist request returns HTTP 2xx | Endpoint acceptance, not proof of unique signup or email verification |

Map these exact names using native GA4 event tags, explicit analytics_storage
additional consent, existing Google setup tag and sanitized page context.
Do not enable automatic click/form collection. No need to count either as
a key event until reporting semantics are approved. The waitlist hook is
the sole permitted change to the original marketing interaction parity hash.

The actual photo tool runs on djgl.lol; /app redirects there. Native preview
routes are not the live tool. Signup, login, upload, processing, download and
verified live purchase instrumentation remain separate work requiring an
approved cross-product consent/data isolation design or native migration.
Do not put GTM on support/auth/payment pages or count Stripe test payments.

Acceptance: with real consented GTM configuration, click CTA and submit a
test waitlist request; verify only named events and sanitized context.
Reject or withdraw consent and repeat; no events should be sent. Failed or
invalid waitlist submissions must not emit waitlist_joined. No production
activation before FIX-19 and live network validation.

The runtime interaction allowlist is intentionally restricted to these two
events. The manual page view and consent events are emitted by the consent
loader, not by the general interaction API. Future native funnel events are
not accepted by the landing API; an optional analytics failure never changes
the customer interaction result. Tests keep the interaction names aligned
with the reviewed GTM recipe. The public browser API is not an authoritative
conversion or fraud-prevention boundary; financial outcomes must come from
verified server state, not arbitrary client calls.

See [native funnel acceptance boundaries](native-funnel-analytics.md) for
the future instrumenting decisions and current deployment constraints.
