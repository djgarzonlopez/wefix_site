import test from "node:test";
import assert from "node:assert/strict";
import {sandboxConfig} from "../server/sandbox-config.mjs";
const env={WEFIX_SANDBOX_ORIGIN:"http://localhost:3080",WEFIX_SANDBOX_ADMISSION:"local-disposable-test-only",WEFIX_SANDBOX_DB_PASSWORD:"a".repeat(48),WEFIX_SANDBOX_ACCESS_TOKEN:"b".repeat(48),MAI_METRICS_TOKEN:"c".repeat(48),STRIPE_MODE:"test",STRIPE_SECRET_KEY:"rk_test_example",STRIPE_PUBLISHABLE_KEY:"pk_test_example",STRIPE_ACCOUNT_ID:"acct_example",STRIPE_WEBHOOK_SECRET:"whsec_example",WEFIX_CREDIT_PACKAGES:JSON.stringify([{id:"small",price:"price_Example",amount:500,currency:"eur",credits:100}])};
test("local sandbox configuration refuses shared credentials and nonlocal origin",()=>{
  assert.equal(sandboxConfig(env).stripe.mode,"test");
  for(const delta of [{DATABASE_URL:"postgres://production"},{MAI_WEFIX_CREDIT_SECRET:"x"},{GOOGLE_CLIENT_ID:"x"},{WEFIX_SANDBOX_ORIGIN:"https://wefix.pics"},{WEFIX_SANDBOX_ACCESS_TOKEN:env.MAI_METRICS_TOKEN},{STRIPE_MODE:"live"},{STRIPE_SECRET_KEY:"sk_live_example"}])assert.throws(()=>sandboxConfig({...env,...delta}));
});
