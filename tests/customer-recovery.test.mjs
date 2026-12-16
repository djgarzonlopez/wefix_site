import test from "node:test";
import assert from "node:assert/strict";
import {resolveStripeCustomer,CUSTOMER_RETRY_WINDOW_MS} from "../server/customer-recovery.mjs";
import {stripeClient} from "../server/stripe.mjs";
const reference="f83dd588-19e4-443f-8ab3-023a25fe1812",now=Date.parse("2026-12-16T12:00:00Z");
const row={reference,email:"private@example.invalid",customer_id:null,created_at:new Date(now-CUSTOMER_RETRY_WINDOW_MS)};
const customer={id:"cus_fixture",livemode:false,metadata:{wefix_customer_ref:reference}};
const result=(data,has_more=false)=>({object:"search_result",has_more,data});
const config={mode:"test",account:"acct_fixture",secret:"sk_test_fixture"};
function fixture(search=result([customer]),direct=customer){
  const calls=[];
  const stripe={
    createCustomer:async r=>{calls.push(["create",r.reference]);return customer;},
    customersByReference:async ref=>{calls.push(["search",ref]);return search;},
    customer:async id=>{calls.push(["read",id]);return direct;}
  };
  return {stripe,calls};
}
test("before the retry deadline the original idempotent create is used",async()=>{
  const {stripe,calls}=fixture();
  assert.deepEqual(await resolveStripeCustomer(stripe,{...row,created_at:new Date(now-CUSTOMER_RETRY_WINDOW_MS+1)},"test",now),customer);
  assert.deepEqual(calls,[["create",reference]]);
});
test("after the deadline recover one exact metadata match by authoritative retrieval without creating",async()=>{
  const {stripe,calls}=fixture();
  assert.deepEqual(await resolveStripeCustomer(stripe,row,"test",now),customer);
  assert.deepEqual(calls,[["search",reference],["read",customer.id]]);
});
test("absence, ambiguity, stale search data and malformed results never permit a new customer",async()=>{
  const other={...customer,id:"cus_other"};
  for(const [search,direct] of [
    [result([]),customer],
    [result([customer,other]),customer],
    [result([customer],true),customer],
    [result([{...customer,livemode:true}]),customer],
    [result([{...customer,metadata:{wefix_customer_ref:"other"}}]),customer],
    [result([{...customer,id:["cus_fixture"]}]),customer],
    [result([customer]),{...customer,deleted:true}],
    [result([customer]),other],
    [result([customer]),{...customer,metadata:{}}],
    [{object:"list",has_more:false,data:[customer]},customer]
  ]){
    const {stripe,calls}=fixture(search,direct);
    await assert.rejects(resolveStripeCustomer(stripe,row,"test",now),{status:409});
    assert.ok(!calls.some(c=>c[0]==="create"));
  }
  const {stripe,calls}=fixture();
  stripe.customersByReference=async()=>{throw Error("provider unavailable");};
  await assert.rejects(resolveStripeCustomer(stripe,row,"test",now));
  assert.deepEqual(calls,[]);
});
test("bound customers use exact retrieval only and malformed local records fail closed",async()=>{
  const {stripe,calls}=fixture();
  assert.deepEqual(await resolveStripeCustomer(stripe,{...row,customer_id:customer.id},"test",now),customer);
  assert.deepEqual(calls,[["read",customer.id]]);
  for(const invalid of [{...row,reference:reference+"\n"},{...row,customer_id:""},{...row,created_at:"bad"},{...row,created_at:new Date(now+121000)}]){
    await assert.rejects(resolveStripeCustomer(stripe,invalid,"test",now),{status:409});
  }
  assert.equal(calls.length,1);
});
test("provider query uses only the exact opaque UUID, bounded result count and pinned API",async()=>{
  const calls=[];
  const stripe=stripeClient(config,async(url,opt)=>{calls.push({url:new URL(url),opt});return Response.json(result([customer]));});
  await stripe.customersByReference(reference);
  assert.equal(calls[0].url.pathname,"/v1/customers/search");
  assert.equal(calls[0].url.searchParams.get("query"),'metadata["wefix_customer_ref"]:"'+reference+'"');
  assert.equal(calls[0].url.searchParams.get("limit"),"2");
  assert.equal(calls[0].opt.method,"GET");
  assert.equal(calls[0].opt.headers["Stripe-Version"],"2026-06-24.dahlia");
  assert.ok(!calls[0].url.href.includes("private"));
  for(const bad of [reference+"\n",reference+'" OR email:"private@example.invalid"',null]){
    await assert.rejects(async()=>stripe.customersByReference(bad),{status:503});
  }
  assert.equal(calls.length,1);
});
