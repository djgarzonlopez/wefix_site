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
  return (await pool.query("SELECT 1 FROM wefix_account_deletions WHERE user_id=$1 AND state<>'complete' LIMIT 1",[userId])).rowCount>0;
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
