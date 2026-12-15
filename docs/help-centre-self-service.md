# Help Centre self-service

The initial website hosting release preserves the existing marketing site,
photo tool and waitlist. This change improves only the native Help Centre
and its support form. No processing, auth retrofit, account-sharing,
credit-return policy, deployment credential, DNS or publication changes.

## Search

Reuse the title/category/description/body relevance weighting and all-token
matching from mAIstudio's Help Centre (reviewed at
a39efa1d29febf937e4d4869ebea081f6b3e98f3, web/help/index.html).
WeFix shares one deterministic search implementation between browser and
server. Ignore common question words, normalise case/accents and selected
UK/US spelling and product synonyms. Rank all meaningful matches by
relevance, editorial position and stable title/slug. Search only the
published English articles admitted by server/help.mjs; the search body
uses parsed human-readable Markdown text, not link destinations or
embedded image URLs. Bound search length and token count. The visible
search results and accessible result count update locally without a
network request per keystroke. The GET form is a no-JavaScript fallback;
query responses are no-store. No new query analytics, cookies, external
search provider or AI inference. Raw search text is not added to metrics
or structured application logs. As with other GET routes, review edge
access-log configuration before launch; do not capture raw queries.

## Contextual guidance

Fixed /help/guides/<context> pages use article keys from the reviewed
WeFix manifest. Only the currently published subset is linked; unavailable
drafts are not advertised. Unknown contexts return 404. Home quick-help
links appear only when a guide has published entries. Articles show up to
three related articles from fixed contexts and their category, excluding
themselves.

The authenticated new-ticket form suggests up to four articles for the
selected support topic. Suggestions are an optional read of the existing
fresh, published-only cache: no new external provider request on the form,
no waiting for cache refresh, and no dependence on that cache for submission.
A cold/unavailable cache still offers a link to browse Help. Links open in
another tab to preserve the ticket draft. The subject and message are not
used for search or transmitted to another service. Suggestions never gate
ticket submission. The existing email fallback and My Tickets route remain.

Context URLs for later application-side integration (not yet added to the
incumbent processing UI): /help/guides/upload, /restore, /upscale, /jobs,
/credits, /downloads, /account, /privacy, /support and /getting-started
under the /help/guides prefix. The later Google OAuth retrofit and account
decision are separate, as is live validation of ticket delivery.

## Acceptance

CI covers search relevance, alias and query bounds, draft/foreign-language
filtering, guide allowlist, related and ticket suggestion scope, no-cache
fallback, desktop/mobile browser search, direct guide navigation and
no-JavaScript search against the production container with synthetic public
provider fixtures. Test existing real OAuth and authenticated two-user
ticket flows during server acceptance; no live Chatwoot data or customer
credentials are used in CI. The merged expanded WeFix content remains a
review candidate until approved and imported without changing unrelated
portal publication state.
