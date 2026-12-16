import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import express from "express";
import {normalizeStripeEvent,stripeEventInbox} from "../server/stripe-event-inbox.mjs";
import {registerBillingPreview} from "../server/billing-preview.mjs";
import {purchases} from "../server/purchases.mjs";

const config={mode:"test",account:"acct_fixture",webhook:"whsec_fixture"};
const id="f83dd588-19e4-443f-8ab3-023a25fe1812";
const event={id:"evt_fixture",type:"checkout.session.completed",livemode:false,data:{object:{id:"cs_test_fixture",customer_email:"private@example.invalid",client_secret:"private-secret"}}};
const normalized=normalizeStripeEvent(event,config);
test("admission retains only bounded provider references and rejects mixed scope",()=>{
  assert.deepEqual(normalized,{id:"evt_fixture",type:event.type,objectId:"cs_test_fixture",chargeId:null,intentId:null});
  const risk={...event,type:"charge.dispute.created",data:{object:{id:"du_fixture",charge:"ch_fixture",payment_intent:null,evidence:{private:"secret"}}}};
  assert.deepEqual(normalizeStripeEvent(risk,config),{id:event.id,type:risk.type,objectId:"du_fixture",chargeId:"ch_fixture",intentId:null});
  assert.equal(normalizeStripeEvent({...event,type:"customer.updated"},config),null);
  for(const invalid of [{...event,livemode:true},{...event,account:"acct_other"},{...event,id:"evt_"+"a".repeat(256)},
    {...event,id:["evt_fixture"]},{...event,data:{object:{id:"cs_live_fixture"}}},
    {...risk,data:{object:{...risk.data.object,charge:"bad"}}}]){
    assert.throws(()=>normalizeStripeEvent(invalid,config),{status:400});
  }
});
test("duplicate event ID compares the immutable reference without reprocessing",async()=>{
  let insert=true,match=true;
  const calls=[],pool={query:async(sql,args)=>{calls.push({sql,args});return {rowCount:sql.startsWith("INSERT")?(insert?1:0):(match?1:0)};}};
  const inbox=stripeEventInbox(pool,config,async()=>assert.fail("enqueue must not process"));
  assert.equal(await inbox.enqueue(event),true);
  assert.deepEqual(calls[0].args,[config.account,config.mode,event.id,event.type,"cs_test_fixture",null,null]);
  assert.ok(!JSON.stringify(calls).includes("private"));
  insert=false;assert.equal(await inbox.enqueue(event),false);
  match=false;await assert.rejects(inbox.enqueue(event),{status:409});
});
test("worker lease processing and retry remain fenced by attempt and original receipt",async()=>{
  const row={stripe_account:config.account,stripe_mode:config.mode,event_id:event.id,event_type:event.type,object_id:normalized.objectId,charge_id:null,payment_intent:null,attempts:2};
  for(const fail of [false,true]){
    const calls=[],metrics=[],pool={query:async(sql,args)=>{calls.push({sql,args});return sql.startsWith("WITH candidate")?{rows:[row]}:{rowCount:1};}};
    const inbox=stripeEventInbox(pool,config,async e=>{
      assert.deepEqual(e,{id:event.id,type:event.type,livemode:false,account:config.account,data:{object:{id:"cs_test_fixture"}}});
      if(fail)throw Error("provider unavailable");
    },(...args)=>metrics.push(args));
    assert.equal(await inbox.retryOne(),true);
    assert.match(calls[0].sql,/FOR UPDATE SKIP LOCKED/);
    assert.deepEqual(calls[0].args,[config.account,config.mode]);
    assert.deepEqual(calls[1].args,[config.account,config.mode,event.id,2]);
    assert.match(calls[1].sql,/attempts=\$4/);
    assert.doesNotMatch(calls[1].sql,/received_at=/);
    assert.deepEqual(metrics,[["webhook_processing",fail?"retry":"success"]]);
  }
});
test("signed risk event with nullable PaymentIntent resolves exact Charge and holds matching purchase",async()=>{
  const row={id,amount:100,currency:"eur",stripe_customer_id:"cus_fixture",payment_intent:"pi_fixture",state:"fulfilled"};
  const charge={id:"ch_fixture",payment_intent:"pi_fixture",paid:true,status:"succeeded",livemode:false,amount:100,currency:"eur",amount_refunded:0,disputed:true};
  const intent={id:"pi_fixture",customer:"cus_fixture",metadata:{wefix_purchase_id:id},livemode:false,status:"succeeded",amount_received:100,currency:"eur",latest_charge:charge};
  const calls=[],pool={query:async(sql,args)=>{calls.push({sql,args});return sql.startsWith("SELECT *")?{rows:[row]}:{rowCount:1};}};
  const stripe={account:async()=>{},charge:async key=>{assert.equal(key,charge.id);return charge;},paymentIntent:async key=>{assert.equal(key,intent.id);return intent;}};
  const risk={...event,type:"charge.dispute.created",data:{object:{id:"du_fixture",charge:charge.id,payment_intent:null}}};
  assert.equal(await purchases(pool,stripe,config,async()=>assert.fail("no allocation"),null,"https://wefix.pics").webhook(risk),true);
  assert.ok(calls.some(c=>c.sql.includes("state='review'")));
  const wrong={...stripe,paymentIntent:async()=>({...intent,customer:"cus_other"})};
  await assert.rejects(purchases(pool,wrong,config,null,null,"https://wefix.pics").webhook(risk),{status:409});
  const unrelated={...stripe,charge:async()=>({...charge,payment_intent:null}),paymentIntent:async()=>assert.fail("no PaymentIntent")};
  assert.equal(await purchases(pool,unrelated,config,null,null,"https://wefix.pics").webhook(risk),false);
});
test("HTTP delivery verifies raw signature and acknowledges only persisted admission",async()=>{
  const app=express(),admissions=[];
  let available=true;
  registerBillingPreview(app,{user:(_req,_res,next)=>next(),sameOrigin:(_req,_res,next)=>next(),noStore:res=>res.set("Cache-Control","no-store"),config,
    service:{enqueueWebhook:async e=>{if(!available)throw Error("db down");admissions.push(e.id);return true;},webhook:async()=>assert.fail("provider processing must not run in HTTP handler")}});
  const server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
  try{
    const url="http://127.0.0.1:"+server.address().port+"/api/stripe/webhook";
    const raw=JSON.stringify(event),ts=Math.floor(Date.now()/1000);
    const signature="t="+ts+",v1="+createHmac("sha256",config.webhook).update(ts+".").update(raw).digest("hex");
    const send=(sig,body=raw)=>fetch(url,{method:"POST",headers:{"Content-Type":"application/json","Stripe-Signature":sig},body});
    let res=await send("bad");assert.equal(res.status,400);await res.text();
    res=await send(signature,raw+" ");assert.equal(res.status,400);await res.text();
    assert.deepEqual(admissions,[]);
    available=false;res=await send(signature);assert.equal(res.status,503);await res.text();
    available=true;res=await send(signature);assert.equal(res.status,200);assert.deepEqual(await res.json(),{received:true});
    assert.deepEqual(admissions,[event.id]);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});

test("refund snapshots admit nullable linkage while other risk event types still require a charge",()=>{
  for(const intent of [null,"pi_fixture"]){
    const refund={...event,type:"refund.created",data:{object:{id:"re_fixture",charge:null,payment_intent:intent}}};
    assert.deepEqual(normalizeStripeEvent(refund,config),{id:event.id,type:refund.type,objectId:"re_fixture",chargeId:null,intentId:intent});
  }
  assert.throws(()=>normalizeStripeEvent({...event,type:"charge.dispute.created",data:{object:{id:"du_fixture",charge:null,payment_intent:"pi_fixture"}}},config),{status:400});
  assert.throws(()=>normalizeStripeEvent({...event,type:"refund.created",data:{object:{id:"re_fixture\n",charge:null,payment_intent:"pi_fixture"}}},config),{status:400});
});
test("nullable refund snapshot is resolved from the exact provider Refund without guessing",async()=>{
  const row={id,amount:100,currency:"eur",stripe_customer_id:"cus_fixture",payment_intent:"pi_fixture",state:"fulfilled"};
  const charge={id:"ch_fixture",payment_intent:"pi_fixture",paid:true,status:"succeeded",livemode:false,amount:100,currency:"eur",amount_refunded:0,disputed:false};
  const intent={id:"pi_fixture",customer:"cus_fixture",metadata:{wefix_purchase_id:id},livemode:false,status:"succeeded",amount_received:100,currency:"eur",latest_charge:charge};
  const refund={id:"re_fixture",charge:null,payment_intent:intent.id,currency:"eur",amount:50,status:"pending"};
  const snapshot={...event,type:"refund.created",data:{object:{id:refund.id,charge:null,payment_intent:intent.id}}};
  const calls=[];
  const pool={query:async(sql,args)=>{calls.push({sql,args});return sql.startsWith("SELECT *")?{rows:[row]}:{rowCount:1};}};
  const provider={account:async()=>{},refund:async key=>{assert.equal(key,refund.id);return refund;},paymentIntent:async key=>{assert.equal(key,intent.id);return intent;},charge:async key=>{assert.equal(key,charge.id);return charge;}};
  const service=s=>purchases(pool,s,config,async()=>assert.fail("no allocation"),null,"https://wefix.pics");
  assert.equal(await service(provider).webhook(snapshot),true);
  assert.ok(calls.some(c=>c.sql.includes("state='review'")));
  for(const delta of [{id:"re_other"},{payment_intent:"pi_other"},{charge:"ch_other"},{amount:101},{currency:"usd"},{charge:["ch_fixture"]}]){
    const before=calls.filter(c=>c.sql.includes("state='review'")).length;
    await assert.rejects(service({...provider,refund:async()=>({...refund,...delta})}).webhook(snapshot),{status:409});
    assert.equal(calls.filter(c=>c.sql.includes("state='review'")).length,before);
  }
  const noLink={...snapshot,data:{object:{id:refund.id,charge:null,payment_intent:null}}};
  assert.equal(await service({...provider,refund:async()=>({...refund,payment_intent:null}),paymentIntent:async()=>assert.fail("no intent")}).webhook(noLink),false);
  assert.equal(await service({...provider,refund:async()=>({...refund,charge:charge.id,payment_intent:null})}).webhook(noLink),true);
});
