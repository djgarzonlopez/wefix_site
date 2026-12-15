# FIX-55 — Analytics foundation

Production tracking remains OFF. FIX-19 is the policy approval dependency.
The protected production GitHub environment variable `GTM_CONTAINER_ID` is
passed by the deploy job through the validated runtime payload to website.env.
It is public configuration, not a credential. Empty values are allowed.
The enrolled root helper at /usr/local/sbin/wefix-deploy must be updated using
the existing reviewed host enrollment procedure BEFORE deploying this revision:
the previous strict payload inventory rejects the new key. The new helper
accepts legacy payloads without the key as well. Do not weaken the allowlist.

The server configuration and browser event contract are intentionally dormant:
no GTM script, consent storage, tag network requests, CSP exceptions or event
hooks are enabled by this PR. Existing marketing parity remains unchanged.
A subsequent reviewed change following FIX-19 must implement consent UI,
withdrawal, retention, narrowly scoped CSP, and the loader; use explicit
sanitized page location/referrer and disable automatic URL/form collection.
Do not enable GTM on support, authentication, payment or photo pages without
a separately reviewed data minimization design. The current public landing
links to the incumbent photo tool on djgl.lol; upload/processing/download
instrumentation needs that code path or a reviewed native migration.
Purchase is deliberately excluded from the generic browser contract:
only verified live payments, deduplicated by transaction ID, may count.
Current Stripe test payments must not enter production GA4.

GTM container: GTM-KP4VPD6Z. GA4 measurement ID belongs in GTM, not this repo.
Before publication use Tag Assistant and GA4 DebugView to prove zero requests
before consent, after rejection, and after withdrawal; review the actual
payloads and check event accuracy, no personal data, and no test revenue.
