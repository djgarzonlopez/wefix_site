import {test} from "node:test";
import assert from "node:assert/strict";
import {projectHelp,markdown} from "../server/help.mjs";
import {admitted,admissionValue,publicMessage,matches,identifier,SupportClient} from "../server/support.mjs";
import {engine,engineConfigured} from "../server/engine.mjs";
const u={id:"stable-user",email:"test@example.invalid",subject:"google-subject",name:"Test"};
const env={CHATWOOT_BASE_URL:"https://support.rogueterrapin.io",CHATWOOT_ACCOUNT_ID:"5",CHATWOOT_INBOX_ID:"9",CHATWOOT_API_ACCESS_TOKEN:"test-only-credential"};
env.MAI_SUPPORT_CREDENTIAL_ADMISSION=admissionValue(env.CHATWOOT_API_ACCESS_TOKEN);
test("published English articles only; HTML and remote images not rendered",()=>{
  const category={slug:"start",name:"Start",locale:"en"};
  const a={slug:"one",title:"One",content:"<script>alert(1)</script> ![x](https://bad.invalid/x)",status:"published",category};
  const data=projectHelp({payload:[category]},{payload:[a,{...a,slug:"draft",status:"draft"},{...a,slug:"foreign",category:{...category,locale:"es"}},{...a,slug:"other",category:{...category,slug:"other"}}]});
  assert.equal(data.articles.length,1);assert(!markdown(a.content).includes("<script>"));assert(!markdown(a.content).includes("<img"));
});
test("admission binds exact tenant, inbox and credential",()=>{
  assert(admitted(env));assert(!admitted({...env,CHATWOOT_ACCOUNT_ID:"4"}));assert(!admitted({...env,CHATWOOT_INBOX_ID:"8"}));assert(!admitted({...env,CHATWOOT_API_ACCESS_TOKEN:"different-test-credential"}));
});
test("ticket scope and message privacy are fail-closed",()=>{
  const c={id:1};const r={id:7,account_id:5,inbox_id:9,meta:{sender:{id:1,identifier:identifier(u)}}};
  assert(matches(r,c,u));assert(!matches({...r,inbox_id:8},c,u));assert(!matches(r,c,{...u,id:"another"}));
  const m={id:1,private:false,inbox_id:9,conversation_id:7,content_type:"text",content:"Hello",message_type:0};
  assert(publicMessage(m,7));assert.equal(publicMessage({...m,private:true},7),null);assert.equal(publicMessage({...m,private:undefined},7),null);assert.equal(publicMessage({...m,conversation_id:8},7),null);
});
test("direct ticket access cannot mutate someone else's conversation",async()=>{
  const calls=[];const fake=async(url,init)=>{calls.push([url,init.method]);return new Response(JSON.stringify({payload:[]}));};
  const client=new SupportClient(env,fake);
  await assert.rejects(client.reply(u,123,"test"));assert.equal(calls.length,1);assert.equal(calls[0][1],"GET");
});
test("engine adapter never accepts arbitrary operation or browser identity",async()=>{
  const settings={MAI_WEFIX_CONTROL_URL:"https://control.example.invalid",MAI_WEFIX_SERVICE_SECRET:"x".repeat(48)};
  assert(engineConfigured(settings));assert(!engineConfigured({...settings,MAI_WEFIX_CONTROL_URL:"http://control.example.invalid"}));
  let captured;
  await engine("profile",u,{subject:"forged"},settings,async(url,init)=>{captured={url,init};return new Response('{"credits":2}');});
  assert.equal(captured.url,"https://control.example.invalid/internal/wefix/v1/profile");
  assert.equal(JSON.parse(captured.init.body).identity.subject,u.subject);
  assert.match(captured.init.headers["x-wefix-signature"],/^[a-f0-9]{64}$/);
  await assert.rejects(engine("../admin",u,{},settings,()=>{throw Error("must not call");}));
});
