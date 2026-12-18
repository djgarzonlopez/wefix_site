import test from "node:test";
import assert from "node:assert/strict";
import {validateSetup,validateCards,confirmCardSetup} from "../js/card-manager.js";
test("only test key, bound intent secret and masked owned card shapes reach the embedded form",()=>{
  const setup={setupIntentId:"seti_example",clientSecret:"seti_example_secret_fixture",publishableKey:"pk_test_fixture"};
  assert.equal(validateSetup(setup),setup);
  assert.throws(()=>validateSetup({...setup,publishableKey:"pk_live_fixture"}));
  assert.throws(()=>validateSetup({...setup,clientSecret:"seti_other_secret_fixture"}));
  const card={id:"pm_example",brand:"visa",last4:"4242",expMonth:12,expYear:2032,isDefault:false};
  assert.deepEqual(validateCards({cards:[card]}),[card]);
  assert.throws(()=>validateCards({cards:[card,card]}));
});
test("embedded card confirmation submits Stripe elements and uses bank-authentication return only if required",async()=>{
  const elements={submit:async()=>({})};
  const stripe={confirmSetup:async opts=>{
    assert.equal(opts.elements,elements);assert.equal(opts.redirect,"if_required");
    assert.equal(opts.confirmParams.return_url,"https://uat.wefix.pics/billing/cards/return");
    return {setupIntent:{id:"seti_example",status:"succeeded"}};
  }};
  assert.equal(await confirmCardSetup(stripe,elements,"seti_example","https://uat.wefix.pics"),"seti_example");
  await assert.rejects(confirmCardSetup(stripe,elements,"seti_other","https://uat.wefix.pics"));
  await assert.rejects(confirmCardSetup(stripe,{submit:async()=>({error:{message:"incomplete"}})},"seti_example","https://uat.wefix.pics"));
});
