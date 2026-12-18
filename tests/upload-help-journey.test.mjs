import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {signIn,publicHelpPage,photoToolPreview} from "../server/ui.mjs";
test("upload sign-in has its own continuation",()=>{
  const html=signIn(false,false,false,"",true);
  assert.match(html,/data-app-signin/);
  assert.match(html,/to upload a photo/);
  assert.doesNotMatch(html,/data-billing-signin|data-new-ticket-signin/);
});
test("help contact panel requires verified identity",()=>{
  assert.doesNotMatch(publicHelpPage("Help","<h1>Help</h1>"),/Need more help|Open My Tickets/);
  const signedIn=publicHelpPage("Help","<h1>Help</h1>",true);
  assert.match(signedIn,/Need more help/);
  assert.match(signedIn,/data-app-nav="help" href="\/help" aria-current="page"/);
  assert.match(signedIn,/href="\/app#\/fix"/);
  assert.doesNotMatch(signedIn,/class="site-header"/);
});
test("native preview allows local selection only and links to billing",()=>{
  const html=photoToolPreview(readFileSync(new URL("../server/photo-tool.html",import.meta.url),"utf8"));
  assert.match(html,/id="v-fix" aria-labelledby/);
  assert.match(html,/id="file" type="file" accept=/);
  assert.doesNotMatch(html,/class="grid" inert|private testing/);
  assert.match(html,/id="go" type="submit" disabled/);
  assert.match(html,/Photo processing is not connected yet/);
  assert.match(html,/class="wrap wefix-account-row"/);
  assert.match(html,/<\/nav><div class="wefix-account-actions"><a class="btn" href="\/billing\/checkout">Buy credits<\/a><button[^>]+data-signout>Sign out<\/button><\/div>/);
  assert.match(html,/id="account-credits"/);
  assert.match(html,/Payment methods/);
  assert.match(html,/href="\/billing\/checkout"/);
  assert.match(html,/href="\/billing\/history"/);
  assert.match(html,/src="\/js\/photo-tool-preview.js"/);
  assert.doesNotMatch(html,/src="\/js\/photo-tool.js"|djgl\.lol/);
});
