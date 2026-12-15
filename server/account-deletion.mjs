// Unmounted coordinator. No public endpoint or scheduled worker is registered.
import {randomUUID} from "node:crypto";
export async function migrateAccountDeletion(pool){
  await pool.query(`
    CREATE TABLE IF NOT EXISTS wefix_account_deletions (
      id uuid PRIMARY KEY,
      user_id text NOT NULL UNIQUE,
      state text NOT NULL DEFAULT 'requested' CHECK (state IN ('requested','financial_review','processing','support','local','complete')),
      created_at timestamptz NOT NULL DEFAULT now(),
      updated_at timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE wefix_account_deletions ADD COLUMN IF NOT EXISTS subject text;
    ALTER TABLE wefix_account_deletions ADD COLUMN IF NOT EXISTS email text;
    ALTER TABLE wefix_account_deletions ADD COLUMN IF NOT EXISTS next_attempt_at timestamptz NOT NULL DEFAULT now();
    ALTER TABLE wefix_account_deletions ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;
    ALTER TABLE wefix_account_deletions ADD COLUMN IF NOT EXISTS support_case_ref uuid;
    ALTER TABLE wefix_account_deletions ADD COLUMN IF NOT EXISTS support_decision text;
    ALTER TABLE wefix_account_deletions ADD COLUMN IF NOT EXISTS financial_case_ref uuid;
    CREATE INDEX IF NOT EXISTS wefix_account_deletions_due_idx ON wefix_account_deletions(next_attempt_at) WHERE state IN ('requested','processing');
  `);
}
export async function requestDeletion(pool,user){
  if(typeof user.subject!=="string"||!user.subject||typeof user.email!=="string"||!user.email)throw new Error("Missing verified identity");
  const conn=await pool.connect();
  try{
    await conn.query("BEGIN");
    await conn.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["wefix-account:"+user.id]);
    const existing=(await conn.query("SELECT id,state FROM wefix_account_deletions WHERE user_id=$1",[user.id])).rows[0];
    if(existing){await conn.query("COMMIT");return existing;}
    const outstanding=(await conn.query("SELECT 1 FROM wefix_purchases WHERE user_id=$1 AND state IN ('pending','paid','review') LIMIT 1",[user.id])).rowCount>0;
    const result=(await conn.query("INSERT INTO wefix_account_deletions(id,user_id,state,subject,email) VALUES($1,$2,$3,$4,$5) RETURNING id,state",[randomUUID(),user.id,outstanding?"financial_review":"requested",user.subject,user.email])).rows[0];
    await conn.query('DELETE FROM "session" WHERE "userId"=$1',[user.id]);
    await conn.query("COMMIT");
    return result;
  }catch(err){await conn.query("ROLLBACK");throw err;}finally{conn.release();}
}
export async function deletionPending(pool,userId){
  return (await pool.query("SELECT 1 FROM wefix_account_deletions WHERE user_id=$1 LIMIT 1",[userId])).rowCount>0;
}

/** One durable delivery attempt. Caller must explicitly provide a remote transport.
 * Financial review is never cleared automatically. No downstream erasure is
 * attempted for rows without a verified identity snapshot.
 */
export async function retryErasureOne(pool,erase){
  const row=(await pool.query(`
    WITH candidate AS (
      SELECT d.id FROM wefix_account_deletions d
      WHERE d.state IN ('requested','processing') AND d.next_attempt_at<=now()
        AND d.subject IS NOT NULL AND d.email IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM wefix_purchases p WHERE p.user_id=d.user_id AND p.state IN ('pending','paid','review'))
      ORDER BY d.next_attempt_at,d.id FOR UPDATE OF d SKIP LOCKED LIMIT 1
    )
    UPDATE wefix_account_deletions d SET state='processing',attempts=attempts+1,
      next_attempt_at=now()+interval '3 minutes',updated_at=now()
    FROM candidate WHERE d.id=candidate.id RETURNING d.id,d.subject,d.email,d.attempts
  `)).rows[0];
  if(!row)return false;
  let state;
  try{
    state=await erase(row);
    if(!["processing","complete"].includes(state))throw new Error("Unexpected receipt");
  }catch{
    await pool.query("UPDATE wefix_account_deletions SET next_attempt_at=now()+interval '5 minutes',updated_at=now() WHERE id=$1 AND state='processing' AND attempts=$2",[row.id,row.attempts]);
    return true;
  }
  if(state==="complete"){
    await pool.query("UPDATE wefix_account_deletions SET state='support',subject=NULL,email=NULL,updated_at=now() WHERE id=$1 AND state='processing' AND attempts=$2",[row.id,row.attempts]);
  }else{
    await pool.query("UPDATE wefix_account_deletions SET next_attempt_at=now()+interval '1 minute',updated_at=now() WHERE id=$1 AND state='processing' AND attempts=$2",[row.id,row.attempts]);
  }
  return true;
}

const receiptUUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const validReceipt=v=>typeof v==="string"&&receiptUUID.test(v)&&v!=="00000000-0000-0000-0000-000000000000";

// Internal-only transition after authorised support retention review.
// An absent contact is NOT inferred from a search result or provider error.
// Case references point to restricted evidence; no free-text PII is stored.
export async function recordSupportResolution(pool,id,{caseRef,decision,attest}){
  if(!validReceipt(id)||!validReceipt(caseRef)||attest!==true||
    !["erased","no_data_verified","lawful_retention_reviewed"].includes(decision))throw new Error("Invalid support resolution");
  const result=await pool.query(
    "UPDATE wefix_account_deletions SET state='local',support_case_ref=$2,support_decision=$3,updated_at=now() WHERE id=$1 AND state='support' AND subject IS NULL AND email IS NULL RETURNING id",
    [id,caseRef,decision]);
  return result.rowCount===1;
}

// Do not infer settlement or authorise financial record deletion here.
// Even fulfilled purchases need a reviewed retention outcome before
// finalisation. The purchase records themselves remain untouched.
export async function recordFinancialResolution(pool,id,{caseRef,attest}){
  if(!validReceipt(id)||!validReceipt(caseRef)||attest!==true)throw new Error("Invalid financial resolution");
  const result=await pool.query(
    "UPDATE wefix_account_deletions d SET financial_case_ref=$2,updated_at=now() WHERE d.id=$1 AND d.state='local' AND NOT EXISTS (SELECT 1 FROM wefix_purchases p WHERE p.user_id=d.user_id AND p.state IN ('pending','paid','review')) RETURNING id",
    [id,caseRef]);
  return result.rowCount===1;
}

// Local-only erasure. No provider calls inside the transaction.
// Requires prior remote receipt, support resolution, and financial review
// for any purchase history. Retention/redaction of financial records is a
// separate approved operation; never delete payment evidence here.
export async function finaliseLocalDeletion(pool,id){
  if(!validReceipt(id))throw new Error("Invalid deletion receipt");
  const conn=await pool.connect();
  try{
    await conn.query("BEGIN");
    const initial=(await conn.query("SELECT user_id FROM wefix_account_deletions WHERE id=$1",[id])).rows[0];
    if(!initial){await conn.query("COMMIT");return false;}
    await conn.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["wefix-account:"+initial.user_id]);
    const row=(await conn.query("SELECT * FROM wefix_account_deletions WHERE id=$1 FOR UPDATE",[id])).rows[0];
    if(row?.state==="complete"){await conn.query("COMMIT");return true;}
    if(!row||row.state!=="local"||!validReceipt(row.support_case_ref)||!["erased","no_data_verified","lawful_retention_reviewed"].includes(row.support_decision)||row.subject!==null||row.email!==null){
      await conn.query("COMMIT");return false;
    }
    const purchases=(await conn.query("SELECT count(*)::int AS total,count(*) FILTER (WHERE state IN ('pending','paid','review'))::int AS outstanding FROM wefix_purchases WHERE user_id=$1",[row.user_id])).rows[0];
    if(purchases.outstanding|| (purchases.total&&!validReceipt(row.financial_case_ref))){await conn.query("COMMIT");return false;}
    await conn.query('DELETE FROM "session" WHERE "userId"=$1',[row.user_id]);
    await conn.query('DELETE FROM "account" WHERE "userId"=$1',[row.user_id]);
    await conn.query('DELETE FROM "user" WHERE id=$1',[row.user_id]);
    await conn.query("UPDATE wefix_account_deletions SET state='complete',updated_at=now() WHERE id=$1 AND state='local'",[id]);
    await conn.query("COMMIT");return true;
  }catch(err){await conn.query("ROLLBACK");throw err;}finally{conn.release();}
}
