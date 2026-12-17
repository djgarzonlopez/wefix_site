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
import {TEST_ACCOUNT,inspectQueues,inspectEvent} from "../server/billing-operations.mjs";

const connectionString=process.env.WEFIX_COMMERCE_CI_DATABASE;
if(connectionString!=="postgresql://wefix:wefix@localhost:5432/wefix")throw Error("Dedicated CI database required");
test("durable webhook inbox survives provider outage, concurrency and replay without duplicate credit grants",async()=>{
  const schema="stripe_inbox_ci_"+randomUUID().replaceAll("-","");
  const admin=new pg.Pool({connectionString});
  let pool,reader;
  try{
    await admin.query("CREATE SCHEMA "+schema);
    pool=new pg.Pool({connectionString,options:"-c search_path="+schema,max:12});
    await migratePurchases(pool);
    // Reproduce the prior table-level check and verify additive migration
    // removes it without losing previously admitted events.
    await pool.query("ALTER TABLE wefix_stripe_events DROP CONSTRAINT wefix_stripe_events_reference_check");
    await pool.query("ALTER TABLE wefix_stripe_events ADD CHECK((event_type LIKE 'checkout.session.%' AND charge_id IS NULL AND payment_intent IS NULL) OR (event_type NOT LIKE 'checkout.session.%' AND charge_id IS NOT NULL))");
    await pool.query("INSERT INTO wefix_stripe_events(stripe_account,stripe_mode,event_id,event_type,object_id,processed_at) VALUES('acct_legacy','test','evt_legacy','checkout.session.completed','cs_test_legacy',now())");
    await migratePurchases(pool);await migratePurchases(pool);await migrateSandboxCredits(pool);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM wefix_stripe_events WHERE event_id='evt_legacy'")).rows[0].n,1);
    reader=new pg.Pool({connectionString,options:"-c search_path="+schema+" -c default_transaction_read_only=on",max:1});
    const config={mode:"test",account:TEST_ACCOUNT};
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
      refund:async key=>({id:key,charge:null,payment_intent:key==="re_unlinked"?null:intentId,currency:"eur",amount:50,status:"pending"}),
      refundsForCharge:async()=>({object:"list",has_more:false,data:[]}),disputesForCharge:async()=>({object:"list",has_more:false,data:[]})};
    const metrics=[],ledger=sandboxCredits(pool,config);
    const svc=purchases(pool,stripe,config,async p=>{allocations++;return ledger(p);},async()=>{},"https://wefix.pics",(...args)=>metrics.push(args));
    const event={id:"evt_checkout",type:"checkout.session.completed",livemode:false,data:{object:{id:sessionId,client_secret:"not-retained",customer_email:"not-retained@example.invalid"}}};
    const admitted=await Promise.all(Array.from({length:8},()=>svc.enqueueWebhook(event)));
    assert.equal(admitted.filter(Boolean).length,1);assert.equal(accesses,0);
    const received=await inspectEvent(reader,config,event.id);
    assert.equal(received.admitted,true);assert.equal(received.processed,false);assert.deepEqual(received.purchase,{id,state:"pending"});
    assert.equal((await inspectEvent(reader,config,"evt_absent")).admitted,false);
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
    const beforeQueue=await inspectQueues(reader,config);
    assert.equal(beforeQueue.purchaseCounts.pending,1);assert.equal(beforeQueue.inbox.pending,1);
    assert.equal(beforeQueue.inbox.processed,0);assert.equal(beforeQueue.oldestUnresolvedPurchases[0].purchaseId,id);
    assert.equal(beforeQueue.inbox.oldestPendingAt,original.received_at.toISOString());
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
    const completed=await inspectEvent(reader,config,event.id);
    assert.equal(completed.processed,true);assert.equal(completed.attempts,2);assert.deepEqual(completed.purchase,{id,state:"fulfilled"});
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
    const riskReport=await inspectEvent(reader,config,risk.id);
    assert.equal(riskReport.riskRecorded,true);assert.equal(riskReport.processed,true);assert.deepEqual(riskReport.purchase,{id,state:"review"});
    const afterQueue=await inspectQueues(reader,config);
    assert.equal(afterQueue.purchaseCounts.review,1);assert.equal(afterQueue.inbox.pending,0);assert.equal(afterQueue.inbox.processed,2);
    assert.equal(afterQueue.inbox.oldestPendingAt,null);

    const nullableRefund={id:"evt_nullableRefund",type:"refund.created",livemode:false,data:{object:{id:"re_fixture",charge:null,payment_intent:intentId}}};
    assert.equal(await svc.enqueueWebhook(nullableRefund),true);
    assert.equal((await row(nullableRefund.id)).charge_id,null);
    assert.equal(await svc.reconcileWebhookOne(),true);
    const refundReport=await inspectEvent(reader,config,nullableRefund.id);
    assert.equal(refundReport.processed,true);assert.equal(refundReport.riskRecorded,true);assert.deepEqual(refundReport.purchase,{id,state:"review"});
    const unrelatedRefund={id:"evt_unlinkedRefund",type:"refund.created",livemode:false,data:{object:{id:"re_unlinked",charge:null,payment_intent:null}}};
    assert.equal(await svc.enqueueWebhook(unrelatedRefund),true);
    assert.equal(await svc.reconcileWebhookOne(),true);
    const unrelatedReport=await inspectEvent(reader,config,unrelatedRefund.id);
    assert.equal(unrelatedReport.processed,true);assert.equal(unrelatedReport.purchase,null);assert.equal(unrelatedReport.riskRecorded,false);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM wefix_payment_risk_events")).rows[0].n,2);
    assert.equal((await pool.query("SELECT count(*)::int AS n FROM wefix_sandbox_credit_receipts")).rows[0].n,1);

    assert.ok(!JSON.stringify([beforeQueue,riskReport,afterQueue]).includes("pi_fixture"));
    assert.ok(!JSON.stringify([beforeQueue,riskReport,afterQueue]).includes("cs_test_fixture"));
    assert.ok(!JSON.stringify([beforeQueue,riskReport,afterQueue]).includes("verified-subject"));
    // The operator connection itself cannot mutate these tables.
    await assert.rejects(reader.query("UPDATE wefix_purchases SET state=state WHERE id=$1",[id]),{code:"25006"});
  }finally{
    try{if(reader)await reader.end();if(pool)await pool.end();await admin.query("DROP SCHEMA IF EXISTS "+schema+" CASCADE");}
    finally{await admin.end();}
  }
});
