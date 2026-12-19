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
test("ticket form does not include an account deletion request flow",()=>{
  const html=newTicketForm(undefined,"",{privacy_or_security:"Privacy and security"},"");
  assert.doesNotMatch(html,/Request account deletion|intent=delete-account|value="privacy_or_security" selected/);
});
test("every served page template supplies the WeFix favicon",()=>{
  for(const p of ["index.html","privacy.html","cookies.html","terms.html","acceptable-use.html","404.html","server/email-confirm.html","server/checkout.html","server/purchase-history.html","server/photo-tool.html"]){
    assert.match(read(p),/<link rel="icon" href="\/?assets\/favicon\.svg"/,p);
  }
  assert.match(page("Help","Help"),/<link rel="icon" href="\/assets\/favicon\.svg"/);
});
