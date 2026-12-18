import test from "node:test";
import assert from "node:assert/strict";
import {purchases} from "../server/purchases.mjs";
const config={mode:"test",account:"acct_fixture"};
const user={id:"user",subject:"subject",email:"test@example.invalid"};
const reference="f83dd588-19e4-443f-8ab3-023a25fe1812",customer={id:"cus_fixture",livemode:false,metadata:{wefix_customer_ref:reference}};
test("portal uses verified scoped Stripe customer and rejects foreign or untrusted sessions",async()=>{
  let session={customer:customer.id,livemode:false,url:"https://billing.stripe.com/p/session/test_fixture"},subject=user.subject,calls=0;
  const pool={query:async(sql,args)=>{
    if(sql.includes("wefix_account_deletions"))return {rowCount:0};
    if(sql.startsWith("SELECT * FROM wefix_stripe_customers")){
      assert.deepEqual(args,[user.id,config.account,config.mode]);return {rows:[{subject,reference,customer_id:customer.id}]};
    }
    return {rowCount:1};
  }};
  const stripe={account:async()=>{},customer:async id=>{assert.equal(id,customer.id);return customer;},
    paymentPortal:async(id,origin)=>{calls++;assert.equal(id,customer.id);assert.equal(origin,"https://uat.wefix.pics");return session;}};
  const svc=purchases(pool,stripe,config,null,null,"https://uat.wefix.pics");
  assert.deepEqual(await svc.paymentPortal(user),{url:session.url});
  session={...session,url:"https://evil.invalid/p/session/test"};await assert.rejects(svc.paymentPortal(user),{status:503});
  session={...session,url:"https://billing.stripe.com/p/session/test_fixture",customer:"cus_other"};await assert.rejects(svc.paymentPortal(user),{status:503});
  subject="other";await assert.rejects(svc.paymentPortal(user),{status:409});assert.equal(calls,3);
  const live=purchases(pool,stripe,{...config,mode:"live"},null,null,"https://wefix.pics");
  await assert.rejects(live.paymentPortal(user),{status:404});
});
test("sandbox balance is isolated by authenticated user, subject, account and mode",async()=>{
  const pool={query:async(sql,args)=>{
    assert.match(sql,/wefix_sandbox_credit_receipts/);assert.match(sql,/p.state='fulfilled'/);
    assert.deepEqual(args,[user.id,user.subject,config.account,config.mode]);return {rows:[{credits:"10"}]};
  }};
  const svc=purchases(pool,{},config,null,null,"https://uat.wefix.pics");
  assert.deepEqual(await svc.creditBalance(user),{mode:"test",credits:10});
  const live=purchases({query:()=>assert.fail("live must not read sandbox receipts")},{},{...config,mode:"live"},null,null,"https://wefix.pics");
  assert.deepEqual(await live.creditBalance(user),{mode:"live",credits:null});
});

test("only masked card details for the correct test customer are returned",async()=>{
  let method={customer:customer.id,livemode:false,type:"card",card:{brand:"visa",last4:"4242",exp_month:12,exp_year:2030,fingerprint:"private"}};
  const pool={query:async(sql)=>sql.startsWith("SELECT * FROM wefix_stripe_customers")?{rows:[{subject:user.subject,reference,customer_id:customer.id}]}:{rowCount:1}};
  const stripe={account:async()=>{},customer:async()=>customer,cardMethods:async()=>({object:"list",has_more:false,data:[method]})};
  const svc=purchases(pool,stripe,config,null,null,"https://uat.wefix.pics");
  assert.deepEqual(await svc.savedCards(user),{cards:[{brand:"visa",last4:"4242",expMonth:12,expYear:2030}]});
  method={...method,customer:"cus_other"};await assert.rejects(svc.savedCards(user),{status:503});
});
