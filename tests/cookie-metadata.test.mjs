import test from "node:test";
import assert from "node:assert/strict";
import {cookieMetadata,checkOAuthCookies} from "./cookie-metadata.mjs";
const valid="__Secure-wefix.state=secret-fixture; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax";
test("cookie evidence includes attributes only, not opaque values",()=>{
  const result=cookieMetadata(valid);
  assert.deepEqual(result,{name:"__Secure-wefix.state",secure:true,httpOnly:true,sameSite:"lax",hostOnly:true,rootPath:true,maxAge:600});
  assert(!JSON.stringify(result).includes("secret-fixture"));
  assert.equal(checkOAuthCookies([result]).length,1);
});
test("rejects unexpected OAuth cookies, bad attributes and excessive lifetime",()=>{
  for(const bad of [
    valid.replace("HttpOnly; ",""),valid.replace("Secure; ",""),
    valid.replace("Path=/","Path=/api/auth"),valid+"; Domain=wefix.pics",
    valid.replace("SameSite=Lax","SameSite=None"),
    valid.replace("Max-Age=600","Max-Age=2592000"),
    valid.replace("__Secure-wefix.state","mai_session"),
    valid.replace("__Secure-wefix.state","__Secure-wefix.session_token")
  ])assert.throws(()=>checkOAuthCookies([cookieMetadata(bad)]));
  assert.throws(()=>checkOAuthCookies([]));
});
test("expiry fallback never includes a cookie value",()=>{
  const now=Date.parse("2026-01-01T00:00:00Z");
  const meta=cookieMetadata("state=do-not-print; Expires=Thu, 01 Jan 2026 00:05:00 GMT; Secure",now);
  assert.equal(meta.maxAge,300);
  assert(!JSON.stringify(meta).includes("do-not-print"));
  assert.throws(()=>cookieMetadata(valid+"; Max-Age=123"));
});
