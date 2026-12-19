// Runs only against the dedicated disposable CI PostgreSQL service.
// Provider calls are in-memory fixtures; all purchase SQL is real.
import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import pg from "pg";
import {migratePurchases} from "../server/purchase-schema.mjs";
import {migrateAccountDeletion,requestDeletion} from "../server/account-deletion.mjs";
import {migrateSandboxCredits,sandboxCredits} from "../server/sandbox-credit-ledger.mjs";
import {purchases} from "../server/purchases.mjs";
import {billingSnapshot} from "../server/billing-metrics.mjs";

const connectionString=process.env.WEFIX_COMMERCE_CI_DATABASE;
if(connectionString!=="postgresql://wefix:wefix@localhost:5432/wefix")throw Error("Dedicated CI database required");
test("PostgreSQL purchase lifecycle, concurrent checkout and exactly-once sandbox credits",async()=>{
  const schema="commerce_ci_"+randomUUID().replaceAll("-","");
  const admin=new pg.Pool({connectionString});
  let pool;
  try{
    await admin.query("CREATE SCHEMA "+schema);
    pool=new pg.Pool({connectionString,options:"-c search_path="+schema,max:12});
    await migratePurchases(pool);
    await migratePurchases(pool);
    await migrateAccountDeletion(pool);
    await migrateSandboxCredits(pool);
    await pool.query('CREATE TABLE "session" ("userId" text)');
    const config={account:"acct_ciFixture",mode:"test",publishable:"pk_test_ciFixture",packages:[{id:"small",price:"price_CiFixture",amount:100,currency:"eur",credits:10}]};
    const user={id:"customer",subject:"verified-subject",email:"fixture@example.invalid"};
    const other={id:"other",subject:"other-subject",email:"other@example.invalid"};
    const sessions=new Map(),customers=new Map();
    let creates=0,allocations=0,riskUnavailable=false,disputeEvidence=null;
    let loseCreateResponse=false,priceUnavailable=false,createGate=null,expires=0;
    let customerCreates=0,customerSearches=0,customerSearchUnavailable=false;
    const stripe={
      account:async()=>{},price:async()=>{if(priceUnavailable)throw Error("price unavailable");},
      createCustomer:async row=>{
        customerCreates++;
        if(!customers.has(row.reference))customers.set(row.reference,{id:"cus_"+row.reference.replaceAll("-",""),livemode:false,metadata:{wefix_customer_ref:row.reference}});
        return customers.get(row.reference);
      },
      customer:async id=>[...customers.values()].find(c=>c.id===id),
      customersByReference:async reference=>{
        customerSearches++;
        if(customerSearchUnavailable)throw Error("search unavailable");
        return {object:"search_result",has_more:false,data:customers.has(reference)?[customers.get(reference)]:[]};
      },
      create:async p=>{
        creates++;
        if(createGate){createGate.entered();await createGate.wait;}
        const sessionId="cs_test_"+p.id.replaceAll("-","");
        if(!sessions.has(sessionId))sessions.set(sessionId,{id:sessionId,created:Math.floor(Date.now()/1000),mode:"payment",status:"open",payment_status:"unpaid",livemode:false,customer:p.stripe_customer_id,client_reference_id:p.id,metadata:{wefix_purchase_id:p.id},amount_total:p.amount,currency:p.currency,client_secret:sessionId+"_secret_fixture"});
        if(loseCreateResponse){loseCreateResponse=false;throw Error("lost checkout response");}
        return sessions.get(sessionId);
      },
      session:async id=>structuredClone(sessions.get(id)),
      sessionsForCustomer:async(customer,since)=>({object:"list",has_more:false,data:[...sessions.values()].filter(s=>s.customer===customer&&s.created>=since)}),
      expire:async id=>{const s=sessions.get(id);if(s.status!=="open")throw Error("not open");expires++;s.status="expired";return structuredClone(s);},
      items:async()=>({has_more:false,data:[{quantity:1,price:{id:"price_CiFixture"},amount_total:100}]}),
      refundsForCharge:async()=>{if(riskUnavailable)throw Error("provider unavailable");return {object:"list",data:[],has_more:false};},
      disputesForCharge:async()=>({object:"list",data:disputeEvidence?[disputeEvidence]:[],has_more:false}),
      paymentIntent:async id=>{
        const s=[...sessions.values()].find(x=>x.payment_intent===id);
        return {id,status:"succeeded",livemode:false,customer:s.customer,metadata:s.metadata,amount_received:100,currency:"eur",latest_charge:{id:"ch_fixture",payment_intent:id,paid:true,status:"succeeded",amount:100,currency:"eur",livemode:false,amount_refunded:0,disputed:false}};
      }
    };
    const ledger=sandboxCredits(pool,config);
    const svc=purchases(pool,stripe,config,async p=>{
      allocations++;
      const result=await ledger(p);
      if(allocations===1)throw Error("simulated lost allocation response");
      return result;
    },async()=>{},"https://wefix.pics");
    const attempts=await Promise.allSettled(Array.from({length:6},()=>svc.start(user,"small",randomUUID())));
    const successes=attempts.filter(x=>x.status==="fulfilled");
    assert.equal(successes.length,1);
    assert.ok(attempts.filter(x=>x.status==="rejected").every(x=>x.reason.status===409));
    assert.equal(creates,1);
    const q=successes[0].value;
    assert.equal((await pool.query("SELECT save_payment_method FROM wefix_purchases WHERE id=$1",[q.id])).rows[0].save_payment_method,true);
    assert.equal((await svc.outstanding(user)).id,q.id);
    assert.equal(await svc.outstanding(other),null);
    await assert.rejects(svc.recover(q.id,other),{status:404});
    assert.equal((await svc.recover(q.id,user)).resumable,true);
    const count=async(table)=>(await pool.query("SELECT count(*)::int AS n FROM "+table)).rows[0].n;
    assert.equal(await count("wefix_purchases"),1);
    // Keep requests within a deterministic fixture window.
    await pool.query("UPDATE wefix_checkout_limits SET window_start=now(),attempts=10 WHERE user_id=$1",[user.id]);
    await assert.rejects(svc.start(user,"small",q.id),{status:429});
    assert.equal(creates,1);
    await pool.query("UPDATE wefix_checkout_limits SET window_start=now()-interval '2 minutes' WHERE user_id=$1",[user.id]);
    assert.equal((await svc.start(user,"small",q.id)).sessionId,q.sessionId);
    const session=sessions.get(q.sessionId);
    Object.assign(session,{status:"complete",payment_status:"paid",payment_intent:"pi_fixture"});
    const event={id:"evt_fixture",type:"checkout.session.completed",livemode:false,data:{object:{id:q.sessionId}}};
    await Promise.all(Array.from({length:5},()=>svc.webhook(event)));
    assert.equal((await svc.status(q.id,user)).state,"paid");
    assert.equal(await count("wefix_sandbox_credit_receipts"),0);
    const verified=(await pool.query("SELECT paid_verified_at FROM wefix_purchases WHERE id=$1",[q.id])).rows[0].paid_verified_at;
    assert.ok(verified instanceof Date);
    // Simulate a payment verified 20 minutes ago while recent retry activity
    // continues touching updated_at. The backlog age must not be reset.
    await pool.query("UPDATE wefix_purchases SET paid_verified_at=now()-interval '20 minutes',updated_at=now() WHERE id=$1",[q.id]);
    const original=(await pool.query("SELECT paid_verified_at FROM wefix_purchases WHERE id=$1",[q.id])).rows[0].paid_verified_at;
    const lease=await Promise.all(Array.from({length:5},()=>svc.retryOne()));
    assert.equal(lease.filter(Boolean).length,1);
    assert.equal(allocations,1);
    assert.equal((await svc.status(q.id,user)).state,"paid");
    assert.equal(await count("wefix_sandbox_credit_receipts"),1);
    const afterRetry=(await pool.query("SELECT paid_verified_at FROM wefix_purchases WHERE id=$1",[q.id])).rows[0].paid_verified_at;
    assert.equal(afterRetry.getTime(),original.getTime());
    const snapshot=await billingSnapshot(pool,config);
    const age=Number(snapshot.match(/wefix_billing_oldest_state_seconds\{state="paid",payment_mode="test"\} ([\d.]+)/)[1]);
    assert.ok(age>=1199,"Payment age must survive recent allocation failures");
    await pool.query("UPDATE wefix_purchases SET next_attempt_at=now() WHERE id=$1",[q.id]);
    await Promise.all(Array.from({length:5},()=>svc.retryOne()));
    assert.equal(allocations,2);
    assert.equal((await svc.status(q.id,user)).state,"fulfilled");
    assert.deepEqual(await svc.creditBalance(user),{mode:"test",credits:10});
    assert.deepEqual(await svc.creditBalance(other),{mode:"test",credits:0});
    const creditHistory=await svc.creditHistory(user);
    assert.deepEqual(creditHistory,{mode:"test",available:true,items:[{id:q.id,date:creditHistory.items[0].date,credits:10,kind:"purchase"}],nextCursor:null});
    assert.deepEqual((await svc.creditHistory(other)).items,[]);
    assert.deepEqual((await svc.creditHistory({...user,subject:"different-subject"})).items,[]);
    await assert.rejects(svc.creditHistory(other,q.id),{status:404});
    assert.deepEqual((await svc.creditHistory(user,q.id)).items,[]);
    assert.deepEqual(await svc.creditBalance({...user,subject:"different-subject"}),{mode:"test",credits:0});
    assert.equal(await count("wefix_sandbox_credit_receipts"),1);
    assert.equal((await pool.query("SELECT credits FROM wefix_sandbox_credit_receipts")).rows[0].credits,10);
    await svc.webhook(event);
    assert.equal(await svc.retryOne(),false);
    assert.equal(await svc.reconcileRiskOne(),false);
    // Simulate a delayed independent risk check with no webhook delivery.
    await pool.query("UPDATE wefix_purchases SET risk_checked_at=now()-interval '26 hours',risk_check_after=now() WHERE id=$1",[q.id]);
    const prior=(await pool.query("SELECT risk_checked_at FROM wefix_purchases WHERE id=$1",[q.id])).rows[0].risk_checked_at;
    riskUnavailable=true;
    const failedRisk=await Promise.all(Array.from({length:5},()=>svc.reconcileRiskOne()));
    assert.equal(failedRisk.filter(Boolean).length,1);
    assert.equal((await svc.status(q.id,user)).state,"fulfilled");
    assert.equal((await pool.query("SELECT risk_checked_at FROM wefix_purchases WHERE id=$1",[q.id])).rows[0].risk_checked_at.getTime(),prior.getTime());
    const riskSnapshot=await billingSnapshot(pool,config);
    assert.match(riskSnapshot,/wefix_billing_risk_due\{payment_mode="test"\} 1/);
    assert.ok(Number(riskSnapshot.match(/wefix_billing_risk_overdue_seconds\{payment_mode="test"\} ([\d.]+)/)[1])>=7199);
    assert.equal(await count("wefix_payment_risk_observations"),0);
    riskUnavailable=false;
    disputeEvidence={id:"du_fixture",charge:"ch_fixture",payment_intent:"pi_fixture",livemode:false,status:"won"};
    await pool.query("UPDATE wefix_purchases SET risk_check_after=now() WHERE id=$1",[q.id]);
    const scanned=await Promise.all(Array.from({length:5},()=>svc.reconcileRiskOne()));
    assert.equal(scanned.filter(Boolean).length,1);
    assert.equal((await svc.status(q.id,user)).state,"review");
    assert.deepEqual(await svc.creditBalance(user),{mode:"test",credits:0});
    assert.equal((await svc.history(user)).items.find(p=>p.id===q.id).state,"review");
    const observations=(await pool.query("SELECT source,dispute_seen,dispute_id FROM wefix_payment_risk_observations WHERE purchase_id=$1",[q.id])).rows;
    assert.deepEqual(observations,[{source:"scheduled",dispute_seen:true,dispute_id:"du_fixture"}]);
    assert.equal(await count("wefix_sandbox_credit_receipts"),1);
    assert.equal(await svc.reconcileRiskOne(),false);
    await svc.webhook(event);
    assert.equal((await svc.status(q.id,user)).state,"review");
    assert.equal(await svc.retryOne(),false);
    const next=await svc.start(user,"small",randomUUID());
    Object.assign(sessions.get(next.sessionId),{status:"expired",payment_status:"unpaid"});
    assert.equal((await svc.recover(next.id,user)).state,"expired");
    const final=await svc.start(user,"small",randomUUID());
    const deletion=await requestDeletion(pool,user);
    assert.equal(deletion.state,"financial_review");
    await assert.rejects(svc.start(user,"small",final.id),{status:409});
    assert.equal(await count("wefix_sandbox_credit_receipts"),1);

    // Lost provider response: bind the existing session, then expire it.
    const orphan=randomUUID();
    loseCreateResponse=true;
    await assert.rejects(svc.start(other,"small",orphan));
    let orphanRow=(await pool.query("SELECT * FROM wefix_purchases WHERE id=$1",[orphan])).rows[0];
    assert.equal(orphanRow.session_id,null);assert.ok(orphanRow.session_create_started_at);
    const recovered=await svc.recover(orphan,other);
    assert.equal(recovered.resumable,true);assert.equal(recovered.cancellable,true);
    orphanRow=(await pool.query("SELECT * FROM wefix_purchases WHERE id=$1",[orphan])).rows[0];
    assert.ok(orphanRow.session_id);
    assert.equal((await svc.cancel(orphan,other)).state,"expired");
    assert.equal(expires,1);

    // Price validation failed before the creation marker: local cancellation
    // releases the reservation without creating or expiring a provider object.
    const neverStarted=randomUUID(),beforeCreates=creates;
    priceUnavailable=true;
    await assert.rejects(svc.start(other,"small",neverStarted));
    priceUnavailable=false;
    assert.equal((await svc.cancel(neverStarted,other)).state,"expired");
    assert.equal(creates,beforeCreates);assert.equal(expires,1);

    // A verified expiry webhook must release even an unbound reservation.
    const lostExpiry=randomUUID();
    loseCreateResponse=true;
    await assert.rejects(svc.start(other,"small",lostExpiry));
    const lostSession="cs_test_"+lostExpiry.replaceAll("-","");
    sessions.get(lostSession).status="expired";
    await svc.webhook({id:"evt_expired",type:"checkout.session.expired",livemode:false,data:{object:{id:lostSession}}});
    const expiredRow=(await pool.query("SELECT state,session_id FROM wefix_purchases WHERE id=$1",[lostExpiry])).rows[0];
    assert.deepEqual(expiredRow,{state:"expired",session_id:lostSession});

    // Cancellation must not assume an in-flight create is absent.
    let entered,release;
    const creating=new Promise(resolve=>{entered=resolve;});
    const wait=new Promise(resolve=>{release=resolve;});
    createGate={entered,wait};
    const racingId=randomUUID(),racing=svc.start(other,"small",racingId);
    await creating;
    try{await assert.rejects(svc.cancel(racingId,other),{status:409});}
    finally{release();}
    const raced=await racing;createGate=null;
    assert.equal((await svc.cancel(raced.id,other)).state,"expired");
    assert.equal(expires,2);
    assert.equal(await count("wefix_sandbox_credit_receipts"),1);

    // Customer creation succeeded remotely but the original response was
    // lost and its idempotency window elapsed. Recover the exact Customer
    // without re-creating it; an absent search match is not permission.
    const orphanUser={id:"orphan-customer",subject:"orphan-subject",email:"orphan@example.invalid"};
    const reference=randomUUID(),remote={id:"cus_"+reference.replaceAll("-",""),livemode:false,metadata:{wefix_customer_ref:reference}};
    customers.set(reference,remote);
    await pool.query("INSERT INTO wefix_stripe_customers(user_id,subject,stripe_account,stripe_mode,reference,email,created_at) VALUES($1,$2,$3,$4,$5,$6,now()-interval '25 hours')",[orphanUser.id,orphanUser.subject,config.account,config.mode,reference,orphanUser.email]);
    const oldCreates=customerCreates,oldSessions=creates,orphanPurchase=randomUUID();
    customerSearchUnavailable=true;
    await assert.rejects(svc.start(orphanUser,"small",orphanPurchase));
    assert.equal(customerCreates,oldCreates);assert.equal(creates,oldSessions);
    customerSearchUnavailable=false;
    customers.delete(reference);
    await assert.rejects(svc.start(orphanUser,"small",orphanPurchase),{status:409});
    assert.equal(customerCreates,oldCreates);assert.equal(creates,oldSessions);
    customers.set(reference,remote);
    const recoveredCustomer=await svc.start(orphanUser,"small",orphanPurchase);
    assert.equal(customerCreates,oldCreates);assert.equal(customerSearches,3);assert.equal(creates,oldSessions+1);
    assert.equal(sessions.get(recoveredCustomer.sessionId).customer,remote.id);
    assert.equal((await pool.query("SELECT customer_id FROM wefix_stripe_customers WHERE reference=$1",[reference])).rows[0].customer_id,remote.id);
    assert.equal((await svc.cancel(orphanPurchase,orphanUser)).state,"expired");
    const nextCustomerPurchase=await svc.start(orphanUser,"small",randomUUID());
    assert.equal(customerSearches,3);assert.equal(customerCreates,oldCreates);
    assert.equal(sessions.get(nextCustomerPurchase.sessionId).customer,remote.id);

    // A real database history page with identical timestamps must not skip
    // or repeat rows; a cursor cannot cross subject/account/mode boundaries.
    const historyUser={id:"history-customer",subject:"history-subject"};
    const timestamp="2026-01-02T03:04:05.123456Z";
    const insertHistory=(userId,subject,account,mode,count,state="fulfilled")=>pool.query(`
      INSERT INTO wefix_purchases(id,user_id,subject,email,package_id,price_id,credits,amount,currency,stripe_account,stripe_mode,state,created_at,payment_intent)
      SELECT gen_random_uuid(),$1,$2,'fixture@example.invalid','small','price_CiFixture',10,100,'eur',$3,$4,$7,$5::timestamptz,
        CASE WHEN $7='expired' THEN NULL ELSE 'pi_'||replace(gen_random_uuid()::text,'-','') END
      FROM generate_series(1,$6::int) RETURNING id`,[userId,subject,account,mode,timestamp,count,state]);
    const inserted=await insertHistory(historyUser.id,historyUser.subject,config.account,"test",107);
    const unpaid=await insertHistory(historyUser.id,historyUser.subject,config.account,"test",5,"expired");
    const foreignSubject=await insertHistory(historyUser.id,"different-subject",config.account,"test",1);
    const foreignAccount=await insertHistory(historyUser.id,historyUser.subject,"acct_other","test",1);
    const foreignMode=await insertHistory(historyUser.id,historyUser.subject,config.account,"live",1);
    const firstPage=await svc.history(historyUser);
    assert.equal(firstPage.items.length,50);assert.equal(firstPage.nextCursor,firstPage.items.at(-1).id);
    const secondPage=await svc.history(historyUser,firstPage.nextCursor);
    assert.equal(secondPage.items.length,50);assert.ok(secondPage.nextCursor);
    const lastPage=await svc.history(historyUser,secondPage.nextCursor);
    assert.equal(lastPage.items.length,7);assert.equal(lastPage.nextCursor,null);
    const all=[...firstPage.items,...secondPage.items,...lastPage.items].map(p=>p.id);
    assert.deepEqual(all,inserted.rows.map(p=>p.id).sort().reverse());
    for(const result of [foreignSubject,foreignAccount,foreignMode,unpaid]){
      await assert.rejects(svc.history(historyUser,result.rows[0].id),{status:404});
    }
    await assert.rejects(svc.history(historyUser,q.id),{status:404});
    await assert.rejects(svc.history(historyUser,"invalid"),{status:404});

  }finally{
    try{if(pool)await pool.end();await admin.query("DROP SCHEMA IF EXISTS "+schema+" CASCADE");}
    finally{await admin.end();}
  }
});
