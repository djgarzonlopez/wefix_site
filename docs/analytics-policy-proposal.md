# FIX-19 — Proposed analytics decision (not approved)

This is engineering decision material for the product owner and legal/privacy
review, not a published cookie policy or legal determination. FIX-55 stays
inactive until the decision, actual Google settings and disclosure are approved.

## Proposed choice

Use optional consented GA4 through a dedicated WeFix GTM container, rather
than cookie-free claims or advertising tracking. The initial collection scope
is the independent wefix.pics landing page only. Rejecting analytics does not
disable the website, help, waitlist, photo tool or purchasing. Use the same
prominence for accepting and rejecting, no preselected acceptance and
accessible controls on the landing and privacy pages. Do not equate clicking
a CTA, scrolling, closing the preferences panel, accepting terms or joining
the waitlist with analytics consent. No Google analytics code is requested
before the saved opt-in; withdrawal stops collection and must be validated.

The AEPD's cookie guidance requires clear, freely given choices and equal
visibility of acceptance/rejection. The controller must determine the actual
legal basis, wording, cookie inventory, transfer safeguards and rights process.
References:
- https://www.aepd.es/guias/guia-cookies.pdf
- https://www.aepd.es/preguntas-frecuentes/17-internet-y-redes-sociales/FAQ-1707-importancia-de-las-cookies-en-la-proteccion-de-datos

## Proposed inventory and retention

| Item | Purpose | Proposed duration/scope |
| --- | --- | --- |
| __Host-wefix_analytics_v1 | Remember accept or reject choice | 180 days; Secure, host-only, SameSite=Lax, Path=/; no user ID |
| _ga | GA pseudonymous browser identifier | At most 180 days, host-only, no renewal per visit; after opt-in only |
| _ga_<container-id> | GA session state | Same proposed limit; verify exact actual cookie names and behavior |
| GA4 user/event-level data | Explore landing funnel, not customer profiles | 2 months; disable retention reset on new activity |

Google's default GA cookies can last two years; these proposed overrides
must be tested rather than inferred from the source code. Browser expiry may
be shorter. GA user/event retention settings do not govern all standard
aggregate reports. Verify actual Google configuration and update this inventory
before legal publication.

- https://support.google.com/analytics/answer/11397207
- https://support.google.com/analytics/answer/7667196
- https://developers.google.com/tag-platform/security/guides/customize-cookies

This is not a complete essential cookie inventory: the website also supports
authentication and other service features. See [website cookie inventory evidence](website-cookie-inventory-evidence.md)
for the observed OAuth initiation cookie and source session settings. Complete
the authenticated and third-party cookie/storage inventory before approval. The
existing public privacy.html remains draft and must be corrected and reviewed
before activation; do not claim that the website sets no cookies.

## Data minimization and use

Only the three landing events are planned initially: page_view,
photo_tool_open_requested (intent, not upload), waitlist_joined (accepted HTTP
response, not verified or unique sign-up). GA may collect standard browser,
device, session and approximate geographical information and use pseudonymous
client/session IDs. Do not describe this as anonymous. The manual page context
is the canonical landing URL and blank referrer. No email, user/customer
IDs, photos, filenames, payment details, support content, arbitrary URL data,
enhanced measurement, automatic forms/clicks, Google signals, ad links,
advertising personalization, user-provided data, or cross-domain linking.
No purchase tracking for Stripe test mode. Actual native Google runtime
requests and automatic events must be reviewed before approval.

This does not measure source/medium reliably for all campaigns because we
intentionally restrict query URLs and referrers. Report the consented
population, not all visitors, and do not infer unsupported conversion totals.

## Outstanding owner/legal decisions

1. Approve optional analytics on the independent WeFix landing only, or
   retain the no-analytics approach.
2. Approve/revise the proposed preference and GA cookie durations and data
   retention, and decide the standard aggregate report retention/access policy.
3. Confirm controller details, Google contract/data-processing terms, transfer
   mechanism and disclosures, essential cookie inventory, privacy contact and
   rights/deletion handling. Confirm whether and how to document proof of
   consent without collecting unnecessary identifiers.
4. Approve customer-facing copy and actual consent/withdrawal experience,
   including handling a browser that refuses preference storage. Consent
   must not be shared with maistudio.live or djgl.lol without separate review.
5. Approve actual Google workspace configuration and acceptance evidence.
   Any later photo-processing/payment instrumentation requires a further
   scope and consent review.

The policy gate must remain false until these decisions are recorded in
FIX-19, the customer-facing notices are finalized, and the actual Google
configuration/acceptance passes. This proposal is not an approval.
