import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {accountHeader,newTicketForm,page} from "../server/ui.mjs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("account nav matches the native portal with navigable photos, account, credits and help",()=>{
  const header=accountHeader("photos");
  assert.match(header,/data-app-nav="photos" href="\/app#\/photos" aria-current="page"/);
  assert.match(header,/data-app-nav="account" href="\/app#\/account"/);
  assert.match(header,/class="wefix-credit-pill" href="\/app#\/account"/);
  assert.match(header,/data-app-nav="help" href="\/help"/);
  assert.doesNotMatch(header,/data-signout/);
});
test("deletion request prefill is a normal support form and cannot perform erasure",()=>{
  const html=newTicketForm(undefined,"",{privacy_or_security:"Privacy and security"},"",true);
  assert.match(html,/action="\/help\/conversations\/new"/);
  assert.match(html,/name="subject"[^>]+value="Request account deletion"/);
  assert.match(html,/value="privacy_or_security" selected/);
  assert.match(html,/Send ticket/);
});
test("every served page template supplies the WeFix favicon",()=>{
  for(const p of ["index.html","privacy.html","cookies.html","terms.html","acceptable-use.html","404.html","server/email-confirm.html","server/checkout.html","server/purchase-history.html","server/photo-tool.html"]){
    assert.match(read(p),/<link rel="icon" href="\/?assets\/favicon\.svg"/,p);
  }
  assert.match(page("Help","Help"),/<link rel="icon" href="\/assets\/favicon\.svg"/);
});
