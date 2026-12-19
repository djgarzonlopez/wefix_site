# UAT account payments

The Account menu displays recorded test credits from the local synthetic ledger, scoped to the signed-in user, verified subject, Stripe account and mode. Refunds/disputes under review are not counted. These credits cannot pay for photo processing. Unpaid checkout attempts remain available for payment recovery but do not appear in purchase history.

Payment methods use the same embedded Stripe SetupIntent pattern as Hōkime and FlogOn. No Customer Portal or portal configuration is required. The account page lists masked cards and supports adding, editing expiry, setting a default, and removing cards. Changing the card number requires adding a replacement card. All PAN/CVC collection occurs in Stripe's embedded Payment Element. A cardholder's bank may require authentication; the server's return handler strips the client secret and the authenticated API verifies the SetupIntent and attached card.

The application creates test-mode card-only SetupIntents with on-session usage. Explicit save consent permits redisplay for future customer-initiated Checkout purchases. No automatic charge or subscription is created. The existing Checkout Session creation parameters remain unchanged. Live card management stays disabled until admitted separately.

UAT: use existing test publishable/secret keys. If using a restricted key, grant SetupIntents write, Payment Methods read/write and Customers read/write. Test add, edit expiry, set default, remove (including the last card), decline, 3-D Secure, and saved-card reuse at embedded Checkout. Verify no real card details are entered. No new webhook or portal configuration is required.

## Portal parity

The shared customer header, My photos destination, account section, Buy credits catalogue cards and short-page footer reuse the existing WeFix UI. My photos and recent jobs explicitly remain unavailable until the isolated processing bridge is admitted. Credit history reads only fulfilled, owner-scoped sandbox receipts in UAT (50 per page), never the shared control ledger. Live job charges, refunds, and credit adjustments require agreement on the authoritative WeFix ledger and scoped processing contract. Account deletion will be self-service only, not a support ticket. Do not expose a customer deletion action until coordinated erasure, retention and payment reconciliation gates are satisfied.
