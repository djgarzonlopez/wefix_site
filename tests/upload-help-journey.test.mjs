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
  assert.match(publicHelpPage("Help","<h1>Help</h1>",true),/Need more help/);
});
test("native preview is visible but cannot select or submit photos",()=>{
  const html=photoToolPreview(readFileSync(new URL("../server/photo-tool.html",import.meta.url),"utf8"));
  assert.match(html,/id="v-fix" aria-labelledby/);
  assert.match(html,/id="file" type="file" disabled/);
  assert.match(html,/class="grid" inert aria-disabled="true"/);
  assert.match(html,/Photo uploads and processing are not enabled/);
  assert.doesNotMatch(html,/src="\/js\/photo-tool.js"|djgl\.lol/);
});
