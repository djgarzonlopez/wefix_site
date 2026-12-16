// Real PostgreSQL queue/ledger regression; only the provider is a fixture.
import test from "node:test";
import assert from "node:assert/strict";
import {randomUUID} from "node:crypto";
import pg from "pg";
import {migratePurchases} from "../server/purchase-schema.mjs";
import {migrateSandboxCredits,sandboxCredits} from "../server/sandbox-credit-ledger.mjs";
import {purchases} from "../server/purchases.mjs";
import {stripeEventInbox} from "../server/stripe-event-inbox.mjs";
import {billingSnapshot} from "../server/billing-metrics.mjs";

const connectionString=process.env.WEFIX_COMMERCE_CI_DATABASE;
if(connectionString!=="postgresql://wefix:wefix@localhost:5432/wefix")throw Error("Dedicated CI database required");
test("durable webhook inbox survives provider outage, concurrency and replay without duplicate credit grants",async()=>{
  const schema="stripe_inbox_ci_"+randomUUID().replaceAll("-","");
  const admin=new pg.Pool({connectionString});
  let pool;
  try{
    await admin.query("CREATE SCHEMA "+schema);
    pool=new pg.Pool({connectionString,options:"-c search_path="+schema,max:12});
    await migratePurchases(pool);await migratePurchases(pool);await migrateSandboxCredits(pool);
    const config={mode:"test",account:"acct_ciFixture"};
    const scope=[config.account,config.mode],id=randomUUID(),user={id:"customer",subject:"verified-subject"};
    const sessionId="cs_test_fixture",intentId="pi_fixture",chargeId="ch_fixture",customer="cus_fixture";
    await pool.query(`INSERT INTO wefix_purchases(id,user_id,subject,email,package_id,price_id,credits,amount,currency,stripe_account,stripe_mode,state,session_id,stripe_customer_id)
      VALUES($1,$2,$3,'fixture@example.invalid','small','price_CiFixture',10,100,'eur',$4,$5,'pending',$6,$7)`,[id,user.id,user.subject,...scope,sessionId,customer]);
    const session={id:sessionId,status:"complete",payment_status:"paid",mode:"payment",livemode:false,customer,client_reference_id:id,metadata:{wefix_purchase_id:id},amount_total:100,currency:"eur",payment_intent:intentId};
    const charge={id:chargeId,payment_intent:intentId,paid:true,status:"succeeded",livemode:false,amount:100,currency:"eur",amount_refunded:0,disputed:false};
    const intent={id:intentId,status:"succeeded",livemode:false,customer,metadata:{wefix_purchase_id:id},amount_received:100,currency:"eur",latest_charge:charge};
    let unavailable=true,accesses=0,allocations=0;
    const stripe={account:async()=>{accesses++;},session:async key=>{assert.equal(key,sessionId);if(unavailable)throw Error("provider down");return session;},
      items:async()=>({has_more:false,data:[{quantity:1,price:{id:"price_CiFixture"},amount_total:100}]}),
      paymentIntent:async key=>{assert.equal(key,intentId);return intent;},charge:async key=>{assert.equal(key,chargeId);return charge;},
      refundsForCharge:async()=>({object:"list",has_more:false,data:[]}),disputesForCharge:async()=>({object:"list",has_more:false,data:[]})};
    const metrics=[],ledger=sandboxCredits(pool,config);
    const svc=purchases(pool,stripe,config,async p=>{allocations++;return ledger(p);},async()=>{},"https://wefix.pics",(...args)=>metrics.push(args));
    const event={id:"evt_checkout",type:"checkout.session.completed",livemode:false,data:{object:{id:sessionId,client_secret:"not-retained",customer_email:"not-retained@example.invalid"}}};
    const admitted=await Promise.all(Array.from({length:8},()=>svc.enqueueWebhook(event)));
    assert.equal(admitted.filter(Boolean).length,1);assert.equal(accesses,0);
    await assert.rejects(svc.enqueueWebhook({...event,data:{object:{id:"cs_test_other"}}}),{status:409});
    assert.equal(await svc.enqueueWebhook({...event,type:"customer.updated"}),false);
    // Same event IDs in different provider scopes are independent.
    const foreign=stripeEventInbox(pool,{mode:"test",account:"acct_other"},async()=>assert.fail("wrong scope"));
    assert.equal(await foreign.enqueue(event),true);
    const live=stripeEventInbox(pool,{mode:"live",account:config.account},async()=>assert.fail("wrong mode"));
    assert.equal(await live.enqueue({...event,livemode:true,data:{object:{id:"cs_live_fixture"}}}),true);
    await pool.query("UPDATE wefix_stripe_events SET received_at=now()-interval '10 minutes' WHERE stripe_account=$1 AND stripe_mode=$2",[...scope]);
    const row=async key=>(await pool.query("SELECT * FROM wefix_stripe_events WHERE stripe_account=$1 AND stripe_mode=$2 AND event_id=$3",[...scope,key])).rows[0];
    const original=await row(event.id);
    assert.ok(!JSON.stringify(original).includes("not-retained"));
    assert.match(await billingSnapshot(pool,config),/wefix_billing_webhook_pending\{payment_mode="test"\} 1/);
    const failed=await Promise.all(Array.from({length:5},()=>svc.reconcileWebhookOne()));
    assert.equal(failed.filter(Boolean).length,1);
    const failedRow=await row(event.id);
    assert.equal(failedRow.attempts,1);assert.equal(failedRow.processed_at,null);
    assert.equal(failedRow.received_at.getTime(),original.received_at.getTime());
    assert.ok(failedRow.next_attempt_at.getTime()>Date.now());
    assert.equal((await svc.status(id,user)).state,"pending");
    assert.equal(await svc.retryOne(),false);assert.equal(allocations,0);
    const age=Number((await billingSnapshot(pool,config)).match(/wefix_billing_webhook_oldest_pending_seconds\{payment_mode="test"\} ([\d.]+)/)[1]);
    assert.ok(age>=599);
    unavailable=false;
    const makeDue=key=>pool.query("UPDATE wefix_stripe_events SET next_attempt_at=now() WHERE stripe_account=$1 AND stripe_mode=$2 AND event_id=$3",[...scope,key]);
    await makeDue(event.id);
    const processed=await Promise.all(Array.from({length:5},()=>svc.reconcileWebhookOne()));
    assert.equal(processed.filter(Boolean).length,1);
    const processedRow=await row(event.id);
    assert.equal(processedRow.attempts,2);assert.ok(processedRow.processed_at instanceof Date);
    assert.equal((await svc.status(id,user)).state,"paid");
    await Promise.all(Array.from({length:5},()=>svc.retryOne()));
    assert.equal((await svc.status(id,user)).state,"fulfilled");assert.equal(allocations,1);
    assert.equal(await svc.enqueueWebhook(event),false);
    // Simulate process death after the authoritative state transition, before
    // marking the inbox row complete. Delivery may repeat, allocation cannot.
    await pool.query("UPDATE wefix_stripe_events SET processed_at=NULL,next_attempt_at=now() WHERE stripe_account=$1 AND stripe_mode=$2 AND event_id=$3",[...scope,event.id]);
    assert.equal(await svc.reconcileWebhookOne(),true);assert.equal(await svc.retryOne(),false);assert.equal(allocations,1);
    const risk={id:"evt_dispute",type:"charge.dispute.created",livemode:false,data:{object:{id:"du_fixture",charge:chargeId,payment_intent:null}}};
    charge.disputed=true;
    assert.equal(await svc.enqueueWebhook(risk),true);
    assert.equal((await svc.status(id,user)).state,"fulfilled");
    assert.equal(await svc.reconcileWebhookOne(),true);
    assert.equal((await svc.status(id,user)).state,"review");
    assert.equal(await svc.enqueueWebhook(risk),false);
    await pool.query("UPDATE wefix_stripe_events SET processed_at=NULL,next_attempt_at=now() WHERE stripe_account=$1 AND stripe_mode=$2 AND event_id=$3",[...scope,risk.id]);
    assert.equal(await svc.reconcileWebhookOne(),true);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM wefix_payment_risk_events")).rows[0].n,1);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM wefix_sandbox_credit_receipts")).rows[0].n,1);
    assert.equal(await svc.reconcileWebhookOne(),false);
    assert.match(await billingSnapshot(pool,config),/wefix_billing_webhook_pending\{payment_mode="test"\} 0/);
    assert.ok(metrics.some(x=>x[0]==="webhook_processing"&&x[1]==="retry"));
    assert.ok(metrics.some(x=>x[0]==="webhook_processing"&&x[1]==="success"));
  }finally{
    try{if(pool)await pool.end();await admin.query("DROP SCHEMA IF EXISTS "+schema+" CASCADE");}
    finally{await admin.end();}
  }
});
