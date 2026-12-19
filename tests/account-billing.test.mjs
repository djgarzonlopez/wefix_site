import test from "node:test";
import assert from "node:assert/strict";
import {purchases} from "../server/purchases.mjs";
const config={mode:"test",account:"acct_fixture",publishable:"pk_test_fixture"};
const user={id:"user",subject:"subject",email:"test@example.invalid"};
const reference="f83dd588-19e4-443f-8ab3-023a25fe1812",customer={id:"cus_fixture",livemode:false,metadata:{wefix_customer_ref:reference},invoice_settings:{default_payment_method:null}};
function fixture(){
  let current={...customer,invoice_settings:{...customer.invoice_settings}},method={id:"pm_fixture",customer:current.id,livemode:false,type:"card",allow_redisplay:"unspecified",
    card:{brand:"visa",last4:"4242",exp_month:12,exp_year:2030,fingerprint:"private"}};
  let setup={id:"seti_fixture",customer:current.id,livemode:false,usage:"on_session",metadata:{wefix_card_setup:"v1"},payment_method_types:["card"],status:"requires_payment_method",client_secret:"seti_fixture_secret_fixture"};
  let mutations=0,subject=user.subject;
  const pool={query:async(sql,args)=>{
    if(sql.includes("wefix_account_deletions"))return {rowCount:0};
    if(sql.startsWith("SELECT * FROM wefix_stripe_customers")){
      assert.deepEqual(args,[user.id,config.account,config.mode]);return {rows:[{subject,reference,customer_id:current.id}]};
    }
    return {rowCount:1};
  }};
  const stripe={account:async()=>{},customer:async id=>{assert.equal(id,current.id);return current;},
    cardMethods:async()=>({object:"list",has_more:false,data:method.customer?[method]:[]}),
    createCardSetup:async(id,key)=>{assert.equal(id,current.id);assert.match(key,/^wefix-card-[a-f0-9]{64}$/);return setup;},
    cardSetup:async()=>setup,cardMethod:async()=>method,
    updateCardMethod:async(id,params)=>{mutations++;assert.equal(id,method.id);method={...method,...(params.allow_redisplay?{allow_redisplay:params.allow_redisplay}:{card:{...method.card,exp_month:params["card[exp_month]"],exp_year:params["card[exp_year]"]}})};return method;},
    defaultCard:async(id,pm)=>{mutations++;assert.equal(id,current.id);current={...current,invoice_settings:{default_payment_method:pm}};return current;},
    detachCard:async()=>{mutations++;method={...method,customer:null};return method;}
  };
  return {svc:purchases(pool,stripe,config,null,null,"https://uat.wefix.pics"),pool,stripe,
    currentMethod:()=>method,setMethod:m=>method={...method,...m},setSetup:s=>setup={...setup,...s},setSubject:s=>subject=s,mutations:()=>mutations};
}
test("setup is scoped to the verified Stripe customer, is on-session only, and never enables live cards",async()=>{
  const f=fixture();
  assert.deepEqual(await f.svc.beginCardSetup(user,reference),{setupIntentId:"seti_fixture",clientSecret:"seti_fixture_secret_fixture",publishableKey:"pk_test_fixture"});
  f.setSetup({customer:"cus_other"});await assert.rejects(f.svc.beginCardSetup(user,reference),{status:503});
  f.setSubject("different");await assert.rejects(f.svc.beginCardSetup(user,reference),{status:409});
  const live=purchases(f.pool,f.stripe,{...config,mode:"live"},null,null,"https://wefix.pics");
  await assert.rejects(live.beginCardSetup(user,reference),{status:404});
});
test("confirmation requires succeeded app-created intent and attached owned card",async()=>{
  const f=fixture();
  await assert.rejects(f.svc.finishCardSetup(user,"seti_fixture"),{status:409});
  f.setSetup({status:"succeeded",payment_method:"pm_fixture",metadata:{}});await assert.rejects(f.svc.finishCardSetup(user,"seti_fixture"),{status:409});
  f.setSetup({metadata:{wefix_card_setup:"v1"},customer:"cus_other"});await assert.rejects(f.svc.finishCardSetup(user,"seti_fixture"),{status:409});
  f.setSetup({customer:customer.id});f.setMethod({customer:"cus_other"});await assert.rejects(f.svc.finishCardSetup(user,"seti_fixture"),{status:409});
  assert.equal(f.mutations(),0);f.setMethod({customer:customer.id});
  const result=await f.svc.finishCardSetup(user,"seti_fixture");
  assert.deepEqual(result,{cards:[{id:"pm_fixture",brand:"visa",last4:"4242",expMonth:12,expYear:2030,isDefault:false}]});
  assert.equal(f.currentMethod().allow_redisplay,"always");
  await f.svc.finishCardSetup(user,"seti_fixture");assert.equal(f.mutations(),1);
});
test("edit, default, detach are owner-verified and allow removing last one-time purchase card",async()=>{
  const f=fixture();
  f.setMethod({customer:"cus_other"});
  for(const operation of ["edit","default","remove"])await assert.rejects(f.svc.changeCard(user,{id:"pm_fixture",operation,expMonth:2,expYear:2032}),{status:409});
  assert.equal(f.mutations(),0);
  f.setMethod({customer:customer.id});
  await assert.rejects(f.svc.changeCard(user,{id:"pm_fixture",operation:"edit",expMonth:13,expYear:2032}),{status:400});
  assert.equal((await f.svc.changeCard(user,{id:"pm_fixture",operation:"edit",expMonth:2,expYear:2032})).cards[0].expMonth,2);
  assert.equal((await f.svc.changeCard(user,{id:"pm_fixture",operation:"default"})).cards[0].isDefault,true);
  assert.deepEqual(await f.svc.changeCard(user,{id:"pm_fixture",operation:"remove"}),{cards:[]});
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


test("credit history returns only scoped fulfilled sandbox receipts and rejects foreign cursors",async()=>{
  let authorized=true;
  const pool={query:async(sql,args)=>{
    assert.match(sql,/wefix_sandbox_credit_receipts/);assert.match(sql,/p.state='fulfilled'/);
    assert.match(sql,/r.user_id=\$1 AND r.subject=\$2 AND p.user_id=\$1 AND p.subject=\$2/);
    assert.deepEqual(args.slice(0,4),[user.id,user.subject,config.account,config.mode]);
    if(sql.includes("AND r.purchase_id=$5"))return {rows:authorized?[{purchase_id:reference}]:[]};
    assert.match(sql,/LIMIT 51/);
    return {rows:[{id:reference,created_at:new Date("2026-12-19T00:00:00Z"),credits:20}]};
  }};
  const svc=purchases(pool,{},config,null,null,"https://uat.wefix.pics");
  assert.deepEqual(await svc.creditHistory(user),{mode:"test",available:true,items:[{id:reference,date:"2026-12-19T00:00:00.000Z",credits:20,kind:"purchase"}],nextCursor:null});
  authorized=false;await assert.rejects(svc.creditHistory(user,reference),{status:404});
  const live=purchases({query:()=>assert.fail("live must not read sandbox receipts")},{},{...config,mode:"live"},null,null,"https://wefix.pics");
  assert.deepEqual(await live.creditHistory(user),{mode:"live",available:false,items:[],nextCursor:null});
});
