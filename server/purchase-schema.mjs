// Additive migration; no provider credentials required.
export async function migratePurchases(pool){
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wefix_purchases (
      id uuid PRIMARY KEY,
      user_id text NOT NULL,
      subject text NOT NULL,
      email text NOT NULL,
      package_id text NOT NULL,
      price_id text NOT NULL,
      credits integer NOT NULL CHECK (credits BETWEEN 1 AND 100000),
      amount integer NOT NULL CHECK (amount > 0),
      currency text NOT NULL CHECK (currency ~ '^[a-z]{3}$'),
      stripe_account text NOT NULL,
      stripe_mode text NOT NULL CHECK (stripe_mode IN ('test','live')),
      session_id text UNIQUE,
      payment_intent text UNIQUE,
      state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','paid','fulfilled','review')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now(),
      next_attempt_at timestamptz NOT NULL DEFAULT now(),
      attempts integer NOT NULL DEFAULT 0
    );
    ALTER TABLE wefix_purchases ADD COLUMN IF NOT EXISTS paid_verified_at timestamptz;
    UPDATE wefix_purchases SET paid_verified_at=created_at WHERE state='paid' AND paid_verified_at IS NULL;
    ALTER TABLE wefix_purchases ADD COLUMN IF NOT EXISTS reconcile_after timestamptz NOT NULL DEFAULT now();
    ALTER TABLE wefix_purchases ADD COLUMN IF NOT EXISTS reconcile_attempts integer NOT NULL DEFAULT 0;
    ALTER TABLE wefix_purchases DROP CONSTRAINT IF EXISTS wefix_purchases_state_check;
    ALTER TABLE wefix_purchases ADD CONSTRAINT wefix_purchases_state_check CHECK (state IN ('pending','paid','fulfilled','review','expired'));
    ALTER TABLE wefix_purchases ADD COLUMN IF NOT EXISTS customer_identity_required boolean NOT NULL DEFAULT false;
    ALTER TABLE wefix_purchases ADD COLUMN IF NOT EXISTS stripe_customer_id text;
    ALTER TABLE wefix_purchases ADD COLUMN IF NOT EXISTS session_tracking_required boolean NOT NULL DEFAULT false;
    ALTER TABLE wefix_purchases ADD COLUMN IF NOT EXISTS session_create_started_at timestamptz;
    -- Preserve the exact provider request for all legacy reservations and retries.
    ALTER TABLE wefix_purchases ADD COLUMN IF NOT EXISTS save_payment_method boolean NOT NULL DEFAULT false;
    CREATE TABLE IF NOT EXISTS wefix_stripe_customers (
      user_id text NOT NULL,
      subject text NOT NULL,
      stripe_account text NOT NULL,
      stripe_mode text NOT NULL CHECK (stripe_mode IN ('test','live')),
      reference uuid NOT NULL UNIQUE,
      email text NOT NULL,
      customer_id text,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(user_id,stripe_account,stripe_mode),
      UNIQUE(stripe_account,stripe_mode,customer_id)
    );
    CREATE TABLE IF NOT EXISTS wefix_checkout_limits (
      user_id text NOT NULL,
      stripe_account text NOT NULL,
      stripe_mode text NOT NULL CHECK (stripe_mode IN ('test','live')),
      window_start timestamptz NOT NULL,
      attempts integer NOT NULL CHECK (attempts BETWEEN 1 AND 10),
      PRIMARY KEY(user_id,stripe_account,stripe_mode)
    );
    ALTER TABLE wefix_purchases ADD COLUMN IF NOT EXISTS risk_checked_at timestamptz;
    ALTER TABLE wefix_purchases ADD COLUMN IF NOT EXISTS risk_check_after timestamptz NOT NULL DEFAULT now();
    ALTER TABLE wefix_purchases ADD COLUMN IF NOT EXISTS risk_attempts integer NOT NULL DEFAULT 0;
    CREATE TABLE IF NOT EXISTS wefix_payment_risk_observations (
      purchase_id uuid NOT NULL REFERENCES wefix_purchases(id),
      source text NOT NULL CHECK (source IN ('fulfilment','scheduled')),
      lease_attempt integer NOT NULL CHECK (lease_attempt>0),
      refund_minor integer NOT NULL CHECK (refund_minor>=0),
      refund_seen boolean NOT NULL,
      dispute_seen boolean NOT NULL,
      refund_id text,
      dispute_id text,
      checked_at timestamptz NOT NULL DEFAULT now(),
      CHECK (refund_seen OR dispute_seen),
      PRIMARY KEY(purchase_id,source,lease_attempt)
    );
    CREATE INDEX IF NOT EXISTS wefix_purchases_risk_due_idx ON wefix_purchases(stripe_account,stripe_mode,risk_check_after,id)
      WHERE state='fulfilled' AND payment_intent IS NOT NULL;
    CREATE TABLE IF NOT EXISTS wefix_payment_risk_events (
      stripe_account text NOT NULL,
      stripe_mode text NOT NULL CHECK (stripe_mode IN ('test','live')),
      event_id text NOT NULL,
      purchase_id uuid NOT NULL REFERENCES wefix_purchases(id),
      payment_intent text NOT NULL,
      event_type text NOT NULL,
      refund_minor integer NOT NULL CHECK (refund_minor>=0),
      disputed boolean NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY(stripe_account,stripe_mode,event_id)
    );
    CREATE TABLE IF NOT EXISTS wefix_stripe_events (
      stripe_account text NOT NULL,
      stripe_mode text NOT NULL CHECK(stripe_mode IN ('test','live')),
      event_id text NOT NULL CHECK(length(event_id)<=255),
      event_type text NOT NULL CHECK(event_type IN ('checkout.session.completed','checkout.session.async_payment_succeeded','checkout.session.expired','charge.refunded','refund.created','refund.updated','refund.failed','charge.dispute.created','charge.dispute.updated','charge.dispute.closed','charge.dispute.funds_withdrawn','charge.dispute.funds_reinstated')),
      object_id text NOT NULL CHECK(length(object_id)<=255),
      charge_id text CHECK(length(charge_id)<=255),
      payment_intent text CHECK(length(payment_intent)<=255),
      received_at timestamptz NOT NULL DEFAULT now(),
      next_attempt_at timestamptz NOT NULL DEFAULT now(),
      attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
      processed_at timestamptz,
      PRIMARY KEY(stripe_account,stripe_mode,event_id)
    );
    -- Earlier inbox releases required a Charge on every risk event. Refund
    -- snapshots can have a nullable Charge and PaymentIntent. Dispute and
    -- charge.refunded references retain the original invariant.
    ALTER TABLE wefix_stripe_events DROP CONSTRAINT IF EXISTS wefix_stripe_events_check;
    ALTER TABLE wefix_stripe_events DROP CONSTRAINT IF EXISTS wefix_stripe_events_reference_check;
    ALTER TABLE wefix_stripe_events ADD CONSTRAINT wefix_stripe_events_reference_check CHECK(
      (event_type LIKE 'checkout.session.%' AND charge_id IS NULL AND payment_intent IS NULL) OR
      event_type LIKE 'refund.%' OR
      (event_type NOT LIKE 'checkout.session.%' AND event_type NOT LIKE 'refund.%' AND charge_id IS NOT NULL)
    );
    CREATE INDEX IF NOT EXISTS wefix_stripe_events_due_idx ON wefix_stripe_events(stripe_account,stripe_mode,next_attempt_at,received_at,event_id) WHERE processed_at IS NULL;
    CREATE INDEX IF NOT EXISTS wefix_payment_risk_purchase_idx ON wefix_payment_risk_events(purchase_id);
    CREATE INDEX IF NOT EXISTS wefix_purchases_pending_idx ON wefix_purchases(stripe_account,stripe_mode,reconcile_after) WHERE state='pending' AND session_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS wefix_purchases_unbound_idx ON wefix_purchases(stripe_account,stripe_mode,reconcile_after)
      WHERE state='pending' AND session_id IS NULL AND stripe_customer_id IS NOT NULL;
    CREATE INDEX IF NOT EXISTS wefix_purchases_owner_idx ON wefix_purchases(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS wefix_purchases_history_idx ON wefix_purchases(user_id,subject,stripe_account,stripe_mode,created_at DESC,id DESC);
    CREATE INDEX IF NOT EXISTS wefix_purchases_retry_idx ON wefix_purchases(next_attempt_at) WHERE state='paid';
  `);
}
