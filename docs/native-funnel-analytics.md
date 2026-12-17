# FIX-55 — Native funnel acceptance boundaries (not activated)

Reviewed against the native migration candidate and commerce code on main,
revision f94dc6f81f736ed8dc0aba9d6778381be4079e06. This document specifies event semantics and blockers;
it is not permission to collect data on authenticated or payment pages.

The hosting release in server/index.mjs redirects /app to the incumbent
photo tool on djgl.lol and rejects the prototype processing routes.
server/processing-preview.mjs is not registered. The current landing
analytics measures a tool-opening intent and an accepted waitlist response,
not the downstream customer funnel. No consent preference or browser ID
may be transferred to the incumbent origin automatically.

## Candidate event boundaries

| Proposed event | Reliable source or required change | Do not count |
| --- | --- | --- |
| sign_up | Successful first creation of a verified WeFix customer, after account-continuity checks; requires a distinct creation receipt | OAuth initiation, waitlist, account migration, returning user |
| login | Completed verified authentication/new session, with consent; auth.mjs identity verifies the session and provider subject but is not itself a login event | Every identity() call, page reload, OAuth redirect, failed verification |
| upload_started | photo-tool.js upload(): after file validation and explicit processing permission, at the actual upload request | File picker, local preview, rejected permission |
| upload_completed | Successful owner-scoped upload response with validated result contract | Local preview, transport retry or an unverified 2xx |
| upload_failed | Failure of an actual upload attempt; distinguish uncertain delivery from confirmed failure | Local validation, user cancellation, successful retry counted as another completed upload |
| processing_started | Distinct accepted job submission (create-order), reconciled by stable request ID; semantics are acceptance/queueing rather than GPU execution | Every retry, form submit, button click, polling |
| processing_completed / processing_failed | Authoritative terminal job outcome; a successful result must actually be available | Historical orders rendered on initial load, each poll, cancelled jobs, transient API errors |
| begin_checkout | Fresh accepted checkout with verified account/mode/quote and usable payment flow; only in approved live funnel | Price click, recovered/resumed attempt, duplicate session initialization, test checkout |
| purchase | purchases.mjs reconcile(): exact provider payment verification and first durable pending-to-paid transition, with risk/financial review and a separate approved live-only delivery design | Stripe browser confirmation, return URL, webhook receipt alone, duplicate/replayed provider events, test-mode rows, unpaid/review-held rows |
| photo_download_requested | Explicit user request through the result download controls | Thumbnails, comparison images, viewing a result |
| photo_downloaded | Requires a separate explicit delivery contract; a successful authorized download response can demonstrate server transfer, not proof the browser saved a file | Download click alone, generic full-size media endpoint, preview fetches |

The native client currently polls orders and replaces job cards when status
changes. A page refresh, failed status request, missing result from the
eight-item recent list, or historical terminal order must not create
another outcome. The result viewer and job cards both use download links;
the same media route also serves previews. Do not equate any media request
with a user-initiated download.

The commerce service supports test and live modes and validates provider
payment before setting paid_verified_at. Its independent allocation worker
may later set fulfilled or review. These are distinct from payment receipt;
define approved revenue timing and any refund/reversal reporting before
creating an analytics purchase. The durable purchase ID can be used
internally for deduplication; any GA transaction identifier and value
require separate privacy review. Do not send customer IDs, Stripe session
or payment intent IDs, emails, photo/job IDs, filenames, URLs or free text.

## Required implementation gates

- Approve the actual native deployment/identity transition and event scope,
  and complete owner-isolated processing and payment acceptance.
- Extend FIX-19 consent and disclosure to the specific downstream events;
  processing permission, authentication and payment do not imply analytics
  consent. No collection, buffering or replay of pre-consent activity.
- Choose and review a first-party minimized event boundary for private
  workflows before introducing a third-party runtime. Keep GTM out of
  authentication, support, photo and payment documents under the current
  policy. No analytics middleware that captures arbitrary request bodies.
- Design bounded deduplication across retries, poll responses, reloads and
  provider reconciliation, with explicit withdrawal/retention handling.
  Do not attach optional collection to the payment or job correctness path.
- Verify events in isolated synthetic tests, consent rejection/withdrawal,
  test/live isolation, and sanitized real Google UAT before separate
  activation review.

No implementation hook, new storage, outbound delivery or active native
event tag is introduced by this document. Keep the existing landing scope
and closed production gate until the independent approvals are recorded.
