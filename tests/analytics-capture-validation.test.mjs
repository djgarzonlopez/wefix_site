import test from "node:test";
import assert from "node:assert/strict";
import {testDestination,googleRequest,captureEvents} from "../deploy/analytics/capture-validation.mjs";
const dest=testDestination("GTM-TEST1234","G-TEST123456");
const base="https://region1.google-analytics.com/g/collect";
const query=new URLSearchParams({tid:dest.measurement,dl:"https://wefix.pics/",dr:"",en:"page_view"});
test("requires separate test IDs, rejects both known production containers",()=>{
  for(const id of ["GTM-KP4VPD6Z","GTM-583CV4N8","bad","",null])assert.throws(()=>testDestination(id,dest.measurement));
  assert.throws(()=>testDestination(dest.container,"G-XXXXXXXXXX"));
});
test("only exact Google scripts are forwarded; collection is capture-only",()=>{
  for(const path of ["gtag/js","gtag/destination"])assert.equal(googleRequest("https://www.googletagmanager.com/"+path+"?id="+dest.measurement,dest),"script");
  assert.equal(googleRequest("https://www.googletagmanager.com/gtm.js?id="+dest.container,dest),"script");
  assert.equal(googleRequest(base+"?"+query,dest),"capture");
  for(const url of [
    "https://www.googletagmanager.com/gtm.js?id=GTM-KP4VPD6Z",
    "https://www.googletagmanager.com/gtm.js?id="+dest.container+"&id="+dest.container,
    "https://www.googletagmanager.com.evil.invalid/gtm.js?id="+dest.container,
    "http://www.googletagmanager.com/gtm.js?id="+dest.container,
    "https://googleads.g.doubleclick.net/pagead/viewthroughconversion/1",
    "https://wefix.pics/api/waitlist",
    "https://www.googletagmanager.com/unknown?id="+dest.container
  ])assert.equal(googleRequest(url,dest),"blocked");
});
test("captures GET, POST and batched event names without forwarding payloads",()=>{
  assert.deepEqual(captureEvents(base+"?"+query,"",dest),["page_view"]);
  const q=new URLSearchParams(query);q.delete("en");
  assert.deepEqual(captureEvents(base+"?"+q,"en=waitlist_joined\nen=photo_tool_open_requested",dest),["waitlist_joined","photo_tool_open_requested"]);
  assert.deepEqual(captureEvents(base+"?"+q,"en=page_view",dest),["page_view"]);
});
test("rejects foreign destination, URLs, PII markers, duplicate and unplanned events",()=>{
  for(const [key,value] of [["tid","G-OTHER123456"],["dl","https://wefix.pics/?email=private"],["dr","https://private.invalid/"],["en","purchase"],["uid","user1"],["ep.email","x"],["up.member","x"],["dt","analytics-uat@example.invalid"],["dt","uat-private-marker"]]){
    const q=new URLSearchParams(query);q.set(key,value);
    assert.throws(()=>captureEvents(base+"?"+q,"",dest));
  }
  assert.throws(()=>captureEvents(base+"?"+query,"en=page_view",dest));
});
