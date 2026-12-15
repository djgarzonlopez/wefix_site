import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {operations} from "../server/engine.mjs";
const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
test("ported tool preserves all processing choices and same-origin assets",()=>{
  const html=read("server/photo-tool.html"),js=read("js/photo-tool.js");
  for(const name of ["restore","upscale","both","custom","deblur","colorize","color_style","era","note"])
    assert.ok(html.includes('value="'+name+'"')||html.includes('name="'+name+'"'),name);
  for(const id of new Set([...js.matchAll(/\$\("#([\w-]+)"\)/g)].map(m=>m[1])))
    assert.ok(html.includes('id="'+id+'"'),id);
  for(const match of js.matchAll(/api\("([a-z-]+)"/g))assert.ok(operations.has(match[1]),match[1]);
  assert.match(html,/href="\/css\/photo-tool.css"/);
  assert.match(html,/src="\/js\/photo-tool.js"/);
  assert.doesNotMatch(html,/<script\s*>|djgl\.lol/);
  assert.doesNotMatch(js,/\/auth\/start|\/api\/photos|\/api\/orders|\/wefix\/api/);
});
test("migration remains unmounted and destructive incomplete operations disabled",()=>{
  assert.doesNotMatch(read("server/index.mjs"),/registerProcessingPreview/);
  assert.match(read("server/photo-tool.html"),/id="del-account"[^>]*disabled/);
  assert.doesNotMatch(read("server/photo-tool.html"),/id="ups-clear"[^>]*disabled/);
  assert.match(read("js/photo-tool.js"),/api\("delete-uploads"\)/);
});

test("account migration is separate from processing proxy",()=>{
  assert.equal(operations.has("migration-start"),false);
  assert.equal(operations.has("migration-confirm"),false);
  assert.match(read("server/processing-preview.mjs"),/app\.post\("\/api\/account\/migration\/"\+action,sameOrigin,user/);
  assert.match(read("js/photo-tool.js"),/fetch\("\/api\/account\/migration\/"\+action/);
});

test("email link confirmation requires explicit POST and leaves tokens out of URLs",()=>{
  const js=read("js/email-confirm.js"),server=read("server/index.mjs");
  assert.match(js,/location.hash.slice\(1\)/);
  assert.match(js,/history.replaceState/);
  assert.match(js,/button.addEventListener\("click"/);
  assert.match(js,/method:"POST"/);
  assert.match(server,/if\(nativeEmailEnabled\)/);
  assert.equal(operations.has("email-signin-link"),false);
  assert.match(read("server/auth.mjs"),/storeToken:"hashed"/);
});

test("transactional delivery is fail closed pending provider selection",async()=>{
  const email=await import("../server/transactional-email.mjs");
  assert.equal(email.transactionalEmailAvailable(),false);
  await assert.rejects(email.sendSigninLink("test@example.invalid","x"));
  assert.doesNotMatch(read("server/engine.mjs"),/email-signin-link/);
});
