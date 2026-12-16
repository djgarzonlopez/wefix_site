import test from "node:test";
import assert from "node:assert/strict";
import {TEST_ACCOUNT,inspectCatalogue,inspectPurchase} from "../server/billing-acceptance.mjs";
const id="c99bdf5e-86b4-4d19-8f42-29dfe12e9ef1";
const config={mode:"test",account:TEST_ACCOUNT,packages:[{id:"small",amount:100,currency:"eur",credits:10,price:"price_test"}]};
const p={id,state:"fulfilled",amount:100,currency:"eur",credits:10,price_id:"price_test",session_id:"cs_test_session",
  payment_intent:"pi_test",stripe_customer_id:"cus_test",session_tracking_required:true,session_create_started_at:new Date(),
  created_at:new Date(),paid_verified_at:new Date(),risk_checked_at:new Date(),observed_at:new Date(),
  receipt_count:1,receipt_matches:true,risk_events:0,risk_observations:0};
const s={id:p.session_id,mode:"payment",status:"complete",payment_status:"paid",customer:"cus_test",
  livemode:false,client_reference_id:id,metadata:{wefix_purchase_id:id},amount_total:100,currency:"eur",payment_intent:"pi_test",
  client_secret:"DO_NOT_PRINT"};
const charge={id:"ch_test",payment_intent:"pi_test",paid:true,status:"succeeded",amount:100,currency:"eur",livemode:false,amount_refunded:0,disputed:false,receipt_url:"https://pay.stripe.com/receipts/PRIVATE"};
function fixture(row=p,session=s,options={}){
  const calls=[];
  const pool={query:async(sql,params)=>{calls.push(["sql",sql,params]);assert.match(sql,/^SELECT /);assert.deepEqual(params,[id,TEST_ACCOUNT]);return {rows:row?[row]:[]};}};
  const stripe={account:async()=>calls.push(["account"]),price:async pkg=>calls.push(["price",pkg.id]),
    session:async key=>{calls.push(["session",key]);return session;},
    items:async key=>{calls.push(["items",key]);return {has_more:false,data:[{quantity:1,price:{id:"price_test"},amount_total:100}]};},
    paymentIntent:async key=>{calls.push(["intent",key]);return {id:"pi_test",status:"succeeded",livemode:false,metadata:{wefix_purchase_id:id},amount_received:100,currency:"eur",customer:"cus_test",latest_charge:{...charge,...options.charge}};},
    refundsForCharge:async key=>{calls.push(["refunds",key]);return {object:"list",has_more:false,data:options.refunds||[]};},
    disputesForCharge:async key=>{calls.push(["disputes",key]);return {object:"list",has_more:false,data:options.disputes||[]};},
    sessionsForCustomer:async()=>({object:"list",has_more:false,data:options.sessions||[]})};
  return {pool,stripe,calls};
}
test("catalogue verifies prices and omits provider identifiers and keys",async()=>{
  const {stripe,calls}=fixture();
  const result=await inspectCatalogue(stripe,config);
  assert.deepEqual(calls,[["account"],["price","small"]]);
  assert.deepEqual(result.packages,[{id:"small",amount:100,currency:"eur",credits:10}]);
});
test("rejects live, foreign account, unknown or invalid purchase before provider calls",async()=>{
  const {pool,stripe,calls}=fixture(null);
  await assert.rejects(inspectCatalogue(stripe,{...config,mode:"live"}));
  await assert.rejects(inspectPurchase(pool,stripe,{...config,account:"acct_other"},id));
  await assert.rejects(inspectPurchase(pool,stripe,config,"invalid"));
  assert.equal(calls.length,0);
  await assert.rejects(inspectPurchase(pool,stripe,config,id));
  assert.equal(calls.length,1);
});
test("fulfilled evidence independently verifies provider proof and single matching receipt without secrets",async()=>{
  const {pool,stripe,calls}=fixture();
  const evidence=await inspectPurchase(pool,stripe,config,id);
  assert.equal(evidence.paymentProof,true);
  assert.equal(evidence.receiptCount,1);
  assert.equal(evidence.receiptMatches,true);
  assert.deepEqual(evidence.inconsistencies,[]);
  assert.deepEqual(evidence.risk,{refundSeen:false,refundMinor:0,disputeSeen:false});
  assert.equal(calls.filter(c=>c[0]==="sql").length,1);
  const output=JSON.stringify(evidence);
  for(const secret of ["DO_NOT_PRINT","PRIVATE","cs_test_session","pi_test","cus_test","ch_test","price_test"])assert.ok(!output.includes(secret));
});
test("pending and locally expired never-started reservations never fabricate payment proof",async()=>{
  for(const state of ["pending","expired"]){
    const {pool,stripe,calls}=fixture({...p,state,session_id:null,payment_intent:null,session_create_started_at:null,
      receipt_count:0,receipt_matches:false,paid_verified_at:null,risk_checked_at:null});
    const result=await inspectPurchase(pool,stripe,config,id);
    assert.equal(result.binding,"never_started");
    assert.equal(result.paymentProof,false);
    assert.equal(result.receiptCount,0);
    assert.deepEqual(result.inconsistencies,[]);
    assert.deepEqual(calls.map(c=>c[0]),["sql","account"]);
  }
});
test("flags missing receipt, provider conflict and unheld refund without changing state",async()=>{
  const a=fixture({...p,receipt_count:0,receipt_matches:false});
  assert.ok((await inspectPurchase(a.pool,a.stripe,config,id)).inconsistencies.includes("fulfilment_unverified"));
  const b=fixture(p,{...s,amount_total:200});
  await assert.rejects(inspectPurchase(b.pool,b.stripe,config,id));
  const c=fixture(p,s,{charge:{amount_refunded:50}});
  const report=await inspectPurchase(c.pool,c.stripe,config,id);
  assert.ok(report.inconsistencies.includes("risk_not_yet_held"));
  assert.equal(report.risk.refundMinor,50);
  const d=fixture({...p,state:"review"},s,{charge:{amount_refunded:50}});
  assert.deepEqual((await inspectPurchase(d.pool,d.stripe,config,id)).inconsistencies,[]);
});
test("discovery is read-only and expiry requires affirmative evidence",async()=>{
  const row={...p,state:"pending",session_id:null,payment_intent:null,receipt_count:0,receipt_matches:false};
  const open={...s,status:"open",payment_status:"unpaid",payment_intent:null,created:Math.floor(p.created_at.getTime()/1000)};
  const a=fixture(row,s,{sessions:[open]});
  const result=await inspectPurchase(a.pool,a.stripe,config,id);
  assert.equal(result.binding,"discovered_read_only");
  assert.equal(result.providerSessionState,"open");
  assert.equal(result.paymentProof,false);
  const b=fixture({...row,state:"expired"},s,{sessions:[]});
  assert.ok((await inspectPurchase(b.pool,b.stripe,config,id)).inconsistencies.includes("expiry_unverified"));
  const c=fixture({...row,state:"expired",session_id:s.id},{...open,status:"expired"});
  assert.deepEqual((await inspectPurchase(c.pool,c.stripe,config,id)).inconsistencies,[]);
});
