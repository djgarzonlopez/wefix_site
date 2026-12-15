import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const source=readFileSync(new URL("../js/photo-tool.js",import.meta.url),"utf8");
const html=readFileSync(new URL("../server/photo-tool.html",import.meta.url),"utf8");
const start=source.indexOf("function photoError("),end=source.indexOf("const say =",start);
const reference="550e8400-e29b-41d4-a716-446655440000";
function apiWith(fetchImpl){
  const context=vm.createContext({fetch:fetchImpl,showSignin:()=>{context.signedOut=true;}});
  vm.runInContext(source.slice(start,end),context);
  return context;
}
test("API error bodies are never exposed; valid reference is preserved",async()=>{
  const c=apiWith(async()=>new Response(JSON.stringify({error:"private database details"}),{status:503,headers:{"X-Request-ID":reference}}));
  await assert.rejects(c.api("upload"),e=>e.status===503&&e.message.includes(reference)&&!e.message.includes("database"));
});
test("invalid references are not displayed and network failures are actionable",async()=>{
  const c=apiWith(async()=>new Response("oops",{status:402,headers:{"X-Request-ID":"private@example.com"}}));
  await assert.rejects(c.api("create-order"),e=>e.status===402&&e.message.includes("credits")&&!e.message.includes("@"));
  const n=apiWith(async()=>{throw Error("private network address");});
  await assert.rejects(n.api("create-order"),e=>e.message.includes("Recent jobs")&&!e.message.includes("private"));
});
test("expired sessions return to sign-in; malformed success is not accepted",async()=>{
  const c=apiWith(async()=>new Response("",{status:401}));
  await assert.rejects(c.api("profile"),e=>e.status===401);
  assert.equal(c.signedOut,true);
  const bad=apiWith(async()=>new Response("not JSON",{status:200,headers:{"X-Request-ID":reference}}));
  await assert.rejects(bad.api("orders"),e=>e.status===503&&e.message.includes(reference));
});
test("status regions and contextual help are available in the photo tool",()=>{
  for(const id of ["jobs-msg","photos-msg","credits-msg"])assert.ok(html.includes('id="'+id+'" role="status"'));
  for(const guide of ["upload","jobs","downloads","credits"])assert.ok(html.includes("/help/guides/"+guide));
  assert.ok(!source.includes("Your credits are back."));
});
