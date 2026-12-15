import test from "node:test";
import assert from "node:assert/strict";
import {checkoutMatches,findUnboundCheckout} from "../server/checkout-recovery.mjs";
import {purchases} from "../server/purchases.mjs";
import {stripeClient} from "../server/stripe.mjs";
const id="a82d84b4-9a65-4e78-b055-315b7ba5e218",user={id:"customer",subject:"subject"};
const config={account:"acct_fixture",mode:"test",secret:"sk_test_fixture"};
const p={id,user_id:user.id,subject:user.subject,package_id:"small",amount:100,credits:10,currency:"eur",price_id:"price_fixture",stripe_customer_id:"cus_fixture",state:"pending",created_at:new Date().toISOString(),session_id:null,session_tracking_required:true,session_create_started_at:new Date()};
const s={id:"cs_test_fixture",customer:p.stripe_customer_id,created:Math.floor(Date.now()/1000),client_reference_id:p.id,metadata:{wefix_purchase_id:p.id},mode:"payment",livemode:false,amount_total:p.amount,currency:p.currency,status:"open",payment_status:"unpaid",client_secret:"cs_test_fixture_secret_example"};
const list=(data,has_more=false)=>({object:"list",data,has_more});
test("session discovery is bounded, exact and checks every page for duplicate purchase references",async()=>{
  const unrelated={...s,id:"cs_test_other",client_reference_id:"other",metadata:{}},calls=[];
  const stripe={account:async()=>{},sessionsForCustomer:async(customer,since,cursor)=>{calls.push({customer,since,cursor});return cursor?list([s]):list([unrelated],true);}};
  assert.deepEqual(await findUnboundCheckout(stripe,p,"test"),s);
  assert.equal(calls[0].customer,p.stripe_customer_id);
  assert.equal(calls[1].cursor,unrelated.id);
  for(const response of [list([{...s,amount_total:1}]),list([{...s,livemode:true}]),list([{...s,customer:"cus_other"}]),list([s,{...s,id:"cs_test_duplicate"}]),list([],true),list([s,s])]){
    await assert.rejects(findUnboundCheckout({...stripe,sessionsForCustomer:async()=>response},p,"test"),{status:409});
  }
  assert.equal(await findUnboundCheckout({...stripe,sessionsForCustomer:async()=>list([])},p,"test"),null);
  assert.equal(checkoutMatches({...p,session_id:"cs_test_other"},s,"test"),false);
});
test("Stripe discovery and expiration use fixed account API and stable mutation key",async()=>{
  const calls=[];
  const stripe=stripeClient(config,async(url,opt)=>{calls.push({url:new URL(url),opt});return new Response(JSON.stringify(s),{status:200});});
  await stripe.sessionsForCustomer(p.stripe_customer_id,123,"cs_test_cursor");await stripe.expire(s.id,p.id);
  assert.equal(calls[0].url.searchParams.get("customer"),p.stripe_customer_id);
  assert.equal(calls[0].url.searchParams.get("created[gte]"),"123");
  assert.equal(calls[0].url.searchParams.get("starting_after"),"cs_test_cursor");
  assert.equal(calls[0].url.searchParams.get("limit"),"100");
  assert.equal(calls[1].url.pathname,"/v1/checkout/sessions/"+s.id+"/expire");
  assert.equal(calls[1].opt.method,"POST");
  assert.equal(calls[1].opt.headers["Idempotency-Key"],"wefix-expire-"+id);
});
function serviceFixture({row:initial={},provider:initialProvider={},expireAction,limited=false}={}){
  let row={...p,...initial},provider={...s,...initialProvider},expires=0,accesses=0;
  const calls=[];
  const pool={query:async(sql,args)=>{
    calls.push({sql,args});
    if(sql.startsWith("INSERT INTO wefix_checkout_limits"))return {rowCount:limited?0:1};
    if(sql.startsWith("SELECT *")){
      if(sql.includes("user_id=$2")&&(args[1]!==user.id||args[2]!==user.subject))return {rows:[]};
      return {rows:[row]};
    }
    if(sql.includes("SET state='expired'")){
      if(sql.includes("session_tracking_required")){
        if(row.session_create_started_at||row.session_id||!row.session_tracking_required)return {rowCount:0};
      }else row.session_id=args[1];
      row.state="expired";return {rowCount:1};
    }
    if(sql.includes("SET session_id=$2,payment_intent=$3,state='paid'")){row.state="paid";return {rowCount:1};}
    if(sql.includes("RETURNING *")&&sql.includes("SET session_id=$2")){row.session_id=args[1];return {rows:[row],rowCount:1};}
    throw Error("Unexpected query: "+sql);
  }};
  const stripe={account:async()=>{accesses++;},session:async()=>provider,
    sessionsForCustomer:async()=>list([provider]),
    items:async()=>({has_more:false,data:[{quantity:1,price:{id:p.price_id},amount_total:p.amount}]}),
    expire:async()=>{expires++;if(expireAction)await expireAction(provider);else provider.status="expired";}
  };
  return {svc:purchases(pool,stripe,config,async()=>assert.fail("no allocation"),null,"https://wefix.pics"),calls,counts:()=>({expires,accesses})};
}
test("owner-scoped cancellation uses provider expiry and resolves a lost expiry response",async()=>{
  const {svc,counts}=serviceFixture({row:{session_id:s.id},expireAction:async provider=>{provider.status="expired";throw Error("lost");}});
  await assert.rejects(svc.cancel(id,{...user,id:"foreign"}),{status:404});
  assert.deepEqual(counts(),{expires:0,accesses:0});
  assert.equal((await svc.cancel(id,user)).state,"expired");
  assert.equal((await svc.cancel(id,user)).state,"expired");
  assert.equal(counts().expires,1);
});
test("concurrent payment wins over expiry and cannot be cancelled",async()=>{
  const {svc,counts}=serviceFixture({row:{session_id:s.id},expireAction:async provider=>{Object.assign(provider,{status:"complete",payment_status:"paid",payment_intent:"pi_fixture"});throw Error("already paid");}});
  assert.equal((await svc.cancel(id,user)).state,"paid");
  assert.equal(counts().expires,1);
});
test("new never-started reservation can close locally; legacy ambiguity must not be guessed",async()=>{
  const local=serviceFixture({row:{session_create_started_at:null,stripe_customer_id:null}});
  assert.equal((await local.svc.cancel(id,user)).state,"expired");
  assert.deepEqual(local.counts(),{expires:0,accesses:0});
  const legacy=serviceFixture({row:{session_tracking_required:false,session_create_started_at:null,stripe_customer_id:null}});
  await assert.rejects(legacy.svc.cancel(id,user),{status:409});
  assert.deepEqual(legacy.counts(),{expires:0,accesses:0});
});
test("unbound provider session is discovered and safely cancelled; shared budget blocks provider I/O",async()=>{
  const orphan=serviceFixture();
  const recovered=await orphan.svc.recover(id,user);
  assert.equal(recovered.cancellable,true);assert.equal(recovered.resumable,true);
  assert.equal((await orphan.svc.cancel(id,user)).state,"expired");
  const limited=serviceFixture({row:{session_id:s.id},limited:true});
  await assert.rejects(limited.svc.recover(id,user),{status:429});
  await assert.rejects(limited.svc.cancel(id,user),{status:429});
  assert.deepEqual(limited.counts(),{expires:0,accesses:0});
});
