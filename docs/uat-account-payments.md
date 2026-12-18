# UAT account payments

The Account menu displays recorded test credits from the local synthetic ledger, scoped to the signed-in user, verified subject, Stripe account and mode. A refund or dispute held for review is not counted; these credits cannot pay for photo processing. The existing payment reservation and reconciliation records are retained, but purchase history only displays verified transactions.

Payment methods are managed via the Stripe-hosted customer portal. WeFix displays only masked card summaries; all card additions, updates and removals are handled by Stripe. A portal session is created server-side for the existing verified Customer binding (or a new binding using the same durable reservation algorithm as Checkout). No client-supplied Customer or PaymentMethod ID is accepted.

Before testing:
- In the **test** Stripe account, open Settings → Billing → Customer portal, enable payment method updates and save. Leave subscriptions disabled for WeFix's one-time credit packages. Do not change the live portal.
- If using restricted API keys, allow Customer Portal session creation and Payment Methods read for the existing test key.
- Test on UAT with synthetic cards, preferably 4242 4242 4242 4242, any valid future expiration and test CVC. Verify add/update/remove in Stripe and then return to Account → Payment methods. Do not use real card details.

The portal is intentionally test-mode only. The existing Checkout parameters and payment identity/retry rules are unchanged. Reuse of newly saved cards within the embedded Checkout and live payment-method admission must be verified before launch.
