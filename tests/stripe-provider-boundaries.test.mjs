import test from "node:test";
import assert from "node:assert/strict";
import {createHmac} from "node:crypto";
import express from "express";
import {registerBillingPreview} from "../server/billing-preview.mjs";
import {paymentConfig,stripeClient,verifyEvent,paidSession} from "../server/stripe.mjs";
const pkg={id:"small",price:"price_fixture",credits:10,amount:100,currency:"eur"};
const env={STRIPE_MODE:"test",STRIPE_SECRET_KEY:"sk_test_fixture",STRIPE_PUBLISHABLE_KEY:"pk_test_fixture",STRIPE_WEBHOOK_SECRET:"whsec_fixture",STRIPE_ACCOUNT_ID:"acct_fixture",WEFIX_CREDIT_PACKAGES:JSON.stringify([pkg])};
const config=paymentConfig(env);
test("runtime admission matches deploy currency and exact-string package contract",()=>{
  for(const delta of [{id:["small"]},{price:["price_fixture"]},{id:"small\n"},{currency:["eur"]},{currency:"jpy"},{currency:"isk"},{amount:"100"},{price:"price_"+"a".repeat(256)}]){
    assert.throws(()=>paymentConfig({...env,WEFIX_CREDIT_PACKAGES:JSON.stringify([{...pkg,...delta}])}),{status:503});
  }
  for(const delta of [{STRIPE_SECRET_KEY:["sk_test_fixture"]},{STRIPE_PUBLISHABLE_KEY:"pk_test_fixture\n"},{STRIPE_ACCOUNT_ID:["acct_fixture"]},{WEFIX_CREDIT_PACKAGES:env.WEFIX_CREDIT_PACKAGES+" ".repeat(8192)}]){
    assert.throws(()=>paymentConfig({...env,...delta}),{status:503});
  }
  for(const currency of ["eur","usd","gbp","cad","aud"])assert.equal(paymentConfig({...env,WEFIX_CREDIT_PACKAGES:JSON.stringify([{...pkg,currency}])}).packages[0].currency,currency);
});
test("Stripe response parser rejects malformed, primitive, invalid UTF-8 and oversized provider responses without leaking content",async()=>{
  for(const response of [
    new Response("sensitive malformed provider content"),
    Response.json(["acct_fixture"]),
    Response.json(null),
    Response.json("acct_fixture"),
    new Response(new Uint8Array([0x7b,0xff,0x7d])),
    new Response(JSON.stringify({id:config.account}),{headers:{"Content-Length":String(5*1024*1024)}}),
    new Response("private provider error",{status:500})
  ]){
    await assert.rejects(stripeClient(config,async()=>response).account(),{status:503,message:"Payment service unavailable"});
  }
  let cancelled=false;
  const stream=new ReadableStream({pull(controller){controller.enqueue(new Uint8Array(1024*1024));},cancel(){cancelled=true;}});
  await assert.rejects(stripeClient(config,async()=>new Response(stream)).account(),{status:503});
  assert.equal(cancelled,true);
  await stripeClient(config,async()=>Response.json({id:config.account})).account();
});
test("signed event envelope rejects coercion and unbounded identifiers even with valid signature",()=>{
  const base={id:"evt_fixture",type:"checkout.session.completed",livemode:false,data:{object:{id:"cs_test_fixture"}}};
  const now=1700000000;
  const verify=e=>{
    const raw=Buffer.from(JSON.stringify(e));
    const signature="t="+now+",v1="+createHmac("sha256",config.webhook).update(now+".").update(raw).digest("hex");
    return verifyEvent(raw,signature,config.webhook,now);
  };
  assert.deepEqual(verify(base),base);
  for(const e of [{...base,id:["evt_fixture"]},{...base,id:"evt_fixture\n"},{...base,id:"evt_"+"a".repeat(256)},{...base,type:"a".repeat(129)},{...base,data:{object:[]}}, {...base,data:{object:"value"}}]){
    assert.throws(()=>verify(e),{status:400});
  }
});
test("payment proof returns false rather than accepting malformed arrays or mismatched session mode",()=>{
  const p={id:"f83dd588-19e4-443f-8ab3-023a25fe1812",session_id:"cs_test_fixture",price_id:pkg.price,amount:100,currency:"eur"};
  const s={id:p.session_id,mode:"payment",status:"complete",payment_status:"paid",livemode:false,client_reference_id:p.id,metadata:{wefix_purchase_id:p.id},amount_total:100,currency:"eur",payment_intent:"pi_fixture"};
  const items={has_more:false,data:[{quantity:1,price:{id:pkg.price},amount_total:100}]};
  assert.equal(paidSession(p,s,items,"test"),true);
  for(const invalid of [null,{has_more:false,data:[null]},{has_more:false,data:{length:1,0:items.data[0]}},{has_more:false,data:"x"}])assert.equal(paidSession(p,s,invalid,"test"),false);
  assert.equal(paidSession(p,{...s,payment_intent:["pi_fixture"]},items,"test"),false);
  assert.equal(paidSession({...p,session_id:"cs_live_fixture"},{...s,id:"cs_live_fixture"},items,"test"),false);
  assert.equal(paidSession(p,s,items,"invalid"),false);
});

test("receipt route sends no-store 429 and retry hint on exhausted provider budget",async()=>{
  const app=express(),user={id:"customer",subject:"verified-subject"};
  registerBillingPreview(app,{user:(req,res,next)=>{req.user=user;next();},sameOrigin:(_req,_res,next)=>next(),
    noStore:res=>res.set("Cache-Control","no-store"),config,
    service:{receipt:async(_id,u)=>{assert.deepEqual(u,user);throw Object.assign(Error("limit"),{status:429});}}});
  const server=await new Promise(resolve=>{const s=app.listen(0,"127.0.0.1",()=>resolve(s));});
  try{
    const res=await fetch("http://127.0.0.1:"+server.address().port+"/api/billing/purchases/f83dd588-19e4-443f-8ab3-023a25fe1812/receipt");
    assert.equal(res.status,429);assert.equal(res.headers.get("retry-after"),"60");assert.equal(res.headers.get("cache-control"),"no-store");
    assert.match(await res.text(),/try again in a minute/);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
