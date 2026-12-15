// Synthetic ledger for Stripe integration acceptance only. Never calls
// mAIstudio or exposes a balance to the production photo application.
export async function migrateSandboxCredits(pool){
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wefix_sandbox_credit_receipts (
      purchase_id uuid PRIMARY KEY REFERENCES wefix_purchases(id),
      user_id text NOT NULL,
      subject text NOT NULL,
      credits integer NOT NULL CHECK(credits BETWEEN 1 AND 100000),
      created_at timestamptz NOT NULL DEFAULT now()
    );
  `);
}
export function sandboxCredits(pool,config){
  if(config?.mode!=="test"||!/^acct_[A-Za-z0-9]+$/.test(config.account||""))throw Error("Invalid sandbox ledger scope");
  return async p=>{
    if(p.stripe_mode!=="test"||p.stripe_account!==config.account)throw Error("Invalid sandbox purchase scope");
    // Match persisted authoritative row; never grant a supplied arbitrary
    // credit quantity. One statement is atomic, even during concurrent retry.
    const result=await pool.query(`
      INSERT INTO wefix_sandbox_credit_receipts(purchase_id,user_id,subject,credits)
      SELECT id,user_id,subject,credits FROM wefix_purchases
      WHERE id=$1 AND stripe_mode='test' AND stripe_account=$2 AND state='paid'
        AND user_id=$3 AND subject=$4 AND credits=$5 AND attempts=$6
      ON CONFLICT(purchase_id) DO UPDATE SET purchase_id=EXCLUDED.purchase_id
      WHERE wefix_sandbox_credit_receipts.user_id=EXCLUDED.user_id
        AND wefix_sandbox_credit_receipts.subject=EXCLUDED.subject
        AND wefix_sandbox_credit_receipts.credits=EXCLUDED.credits
      RETURNING purchase_id,credits
    `,[p.id,config.account,p.user_id,p.subject,p.credits,p.attempts]);
    if(result.rowCount!==1||result.rows[0].purchase_id!==p.id||result.rows[0].credits!==p.credits)throw Error("Sandbox allocation unavailable");
    return "granted";
  };
}
