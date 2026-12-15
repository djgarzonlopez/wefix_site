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
    CREATE INDEX IF NOT EXISTS wefix_purchases_owner_idx ON wefix_purchases(user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS wefix_purchases_retry_idx ON wefix_purchases(next_attempt_at) WHERE state='paid';
  `);
}
