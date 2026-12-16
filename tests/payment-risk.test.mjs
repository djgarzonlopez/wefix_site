import test from "node:test";
import assert from "node:assert/strict";
import {inspectPaymentRisk,holdPaymentRisk,riskReconciler} from "../server/payment-risk.mjs";
import {stripeClient} from "../server/stripe.mjs";
import {purchases} from "../server/purchases.mjs";

const config={account:"acct_fixture",mode:"test",secret:"sk_test_fixture"};
const p={id:"a82d84b4-9a65-4e78-b055-315b7ba5e218",amount:100,currency:"eur",payment_intent:"pi_fixture",stripe_customer_id:"cus_fixture",attempts:2,risk_attempts:3};
const charge={id:"ch_fixture",payment_intent:p.payment_intent,paid:true,status:"succeeded",amount:p.amount,currency:p.currency,livemode:false,amount_refunded:0,disputed:false};
const intent={id:p.payment_intent,status:"succeeded",livemode:false,customer:p.stripe_customer_id,metadata:{wefix_purchase_id:p.id},amount_received:p.amount,currency:p.currency,latest_charge:charge};
const list=(...data)=>({object:"list",data,has_more:false});
const refund={id:"re_fixture",charge:charge.id,payment_intent:p.payment_intent,currency:p.currency,amount:50,status:"failed"};
const dispute={id:"du_fixture",charge:charge.id,payment_intent:p.payment_intent,livemode:false,status:"won"};
const stripe=(overrides={})=>({account:async()=>{},paymentIntent:async()=>intent,refundsForCharge:async()=>list(),disputesForCharge:async()=>list(),...overrides});

test("bounded authenticated Stripe list queries use charge scope",async()=>{
  const seen=[];
  const provider=stripeClient(config,async(url,opt)=>{seen.push({url:new URL(url),opt});return new Response(JSON.stringify(list()),{status:200,headers:{"content-type":"application/json"}});});
  await provider.refundsForCharge(charge.id);await provider.disputesForCharge(charge.id);
  assert.deepEqual(seen.map(x=>x.url.pathname),["/v1/refunds","/v1/disputes"]);
  for(const x of seen){assert.equal(x.url.searchParams.get("charge"),charge.id);assert.equal(x.url.searchParams.get("limit"),"1");assert.equal(x.opt.method,"GET");}
});
test("historical failed refund or closed dispute requires review even with clean current charge",async()=>{
  const clear=await inspectPaymentRisk(stripe(),config,p);
  assert.deepEqual(clear,{refundMinor:0,refundSeen:false,disputeSeen:false,refundId:null,disputeId:null});
  const result=await inspectPaymentRisk(stripe({refundsForCharge:async()=>list(refund),disputesForCharge:async()=>list(dispute)}),config,p);
  assert.deepEqual(result,{refundMinor:0,refundSeen:true,disputeSeen:true,refundId:refund.id,disputeId:dispute.id});
});
test("malformed evidence, wrong charge/customer/mode or provider outage fails closed",async()=>{
  for(const override of [
    {paymentIntent:async()=>({...intent,customer:"cus_other"})},
    {paymentIntent:async()=>({...intent,livemode:true})},
    {refundsForCharge:async()=>list({...refund,charge:"ch_other"})},
    {refundsForCharge:async()=>list(null)},
    {refundsForCharge:async()=>({object:"list",data:[],has_more:true})},
    {refundsForCharge:async()=>{throw Error("unavailable");}},
    {disputesForCharge:async()=>list({...dispute,livemode:true})},
    {disputesForCharge:async()=>list({...dispute,payment_intent:"pi_other"})}
  ])await assert.rejects(inspectPaymentRisk(stripe(override),config,p));
});
test("historical refund prevents pre-allocation credit grant and records fenced evidence",async()=>{
  const calls=[],pool={query:async(sql,args)=>{calls.push({sql,args});return sql.startsWith("WITH candidate")?{rows:[p]}:{rowCount:1};}};
  const svc=purchases(pool,stripe({refundsForCharge:async()=>list(refund)}),config,async()=>assert.fail("no allocation"),null,"https://wefix.pics");
  assert.equal(await svc.retryOne(),true);
  const held=calls.find(x=>x.sql.startsWith("WITH held"));
  assert.match(held.sql,/state='paid' AND attempts=\$5/);
  assert.deepEqual(held.args,[p.id,config.account,config.mode,p.payment_intent,p.attempts,"fulfilment",0,true,false,refund.id,null]);
});
test("scheduled scan fences leases and retries errors without clearing prior check",async()=>{
  for(const [provider,outcome] of [[stripe(),"success"],[stripe({disputesForCharge:async()=>list(dispute)}),"review"],[stripe({refundsForCharge:async()=>{throw Error("down");}}),"retry"]]){
    const calls=[],metrics=[],pool={query:async(sql,args)=>{calls.push({sql,args});return sql.startsWith("WITH candidate")?{rows:[p]}:{rowCount:1};}};
    assert.equal(await riskReconciler(pool,provider,config,(...args)=>metrics.push(args))(),true);
    assert.match(calls[0].sql,/FOR UPDATE SKIP LOCKED/);
    assert.match(calls[0].sql,/state='fulfilled'/);
    assert.deepEqual(calls[0].args,[config.account,config.mode]);
    assert.deepEqual(metrics,[["risk_reconciliation",outcome]]);
    if(outcome==="review")assert.match(calls[1].sql,/state='fulfilled' AND risk_attempts=\$5/);
    if(outcome==="retry"){assert.match(calls[1].sql,/interval '5 minutes'/);assert.doesNotMatch(calls[1].sql,/risk_checked_at/);}
    if(outcome==="success")assert.match(calls[1].sql,/risk_checked_at=now\(\)/);
  }
  assert.equal(await riskReconciler({query:async()=>({rows:[]})},stripe(),config)(),false);
  assert.equal(await holdPaymentRisk({query:async()=>({rowCount:0})},p,config,{refundSeen:true,refundMinor:1,disputeSeen:false,refundId:null,disputeId:null},"scheduled"),false);
});

test("historical refund with a nullable PaymentIntent still holds the exact verified charge",async()=>{
  const result=await inspectPaymentRisk(stripe({refundsForCharge:async()=>list({...refund,payment_intent:null})}),config,p);
  assert.equal(result.refundSeen,true);assert.equal(result.refundId,refund.id);
  for(const reference of ["pi_other",undefined,["pi_fixture"]]){
    await assert.rejects(inspectPaymentRisk(stripe({refundsForCharge:async()=>list({...refund,payment_intent:reference})}),config,p));
  }
});
