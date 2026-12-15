// Unmounted foundation. No remote deletion or public endpoint is registered.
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
  `);
}
export async function requestDeletion(pool,user){
  const conn=await pool.connect();
  try{
    await conn.query("BEGIN");
    await conn.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",["wefix-account:"+user.id]);
    const existing=(await conn.query("SELECT id,state FROM wefix_account_deletions WHERE user_id=$1",[user.id])).rows[0];
    if(existing){await conn.query("COMMIT");return existing;}
    const outstanding=(await conn.query("SELECT 1 FROM wefix_purchases WHERE user_id=$1 AND state IN ('pending','paid','review') LIMIT 1",[user.id])).rowCount>0;
    const result=(await conn.query("INSERT INTO wefix_account_deletions(id,user_id,state) VALUES($1,$2,$3) RETURNING id,state",[randomUUID(),user.id,outstanding?"financial_review":"requested"])).rows[0];
    await conn.query('DELETE FROM "session" WHERE "userId"=$1',[user.id]);
    await conn.query("COMMIT");
    return result;
  }catch(err){await conn.query("ROLLBACK");throw err;}finally{conn.release();}
}
export async function deletionPending(pool,userId){
  return (await pool.query("SELECT 1 FROM wefix_account_deletions WHERE user_id=$1 AND state<>'complete' LIMIT 1",[userId])).rowCount>0;
}
