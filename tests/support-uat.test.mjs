import test from "node:test";
import assert from "node:assert/strict";
import {SupportClient,admissionValue,identifier,matches} from "../server/support.mjs";
const user={id:"stable-user",email:"test@example.invalid",name:"Test"};
const env={CHATWOOT_BASE_URL:"https://support.rogueterrapin.io",CHATWOOT_ACCOUNT_ID:"5",CHATWOOT_INBOX_ID:"9",CHATWOOT_API_ACCESS_TOKEN:"test-only-credential",MAI_LOGS_ENVIRONMENT:"uat"};
env.MAI_SUPPORT_CREDENTIAL_ADMISSION=admissionValue(env.CHATWOOT_API_ACCESS_TOKEN);
test("UAT contact namespace cannot match a production contact or ticket",async()=>{
  assert.equal(identifier(user),"wefix-user:stable-user");
  assert.equal(identifier(user,"uat"),"wefix-uat-user:stable-user");
  const contact={id:1};
  const record={id:7,account_id:5,inbox_id:9,meta:{sender:{id:1,identifier:identifier(user)}}};
  assert(!matches(record,contact,user,"uat"));
  const calls=[];
  const client=new SupportClient(env,async(url,init)=>{
    calls.push([url,init.method]);
    return new Response(JSON.stringify({payload:[{...contact,identifier:identifier(user),email:user.email}]}));
  });
  assert.deepEqual(await client.list(user),[]);
  assert.equal(calls.length,1);
  assert.match(calls[0][0],/q=wefix-uat-user%3Astable-user/);
});
test("UAT creation is labelled without changing production identifiers",async()=>{
  const contact={id:1,identifier:identifier(user,"uat"),email:user.email,contact_inboxes:[{inbox:{id:9},source_id:"fixture-source"}]};
  const requests=[];
  const client=new SupportClient(env,async(url,init)=>{
    requests.push([url,init.method,init.body?JSON.parse(init.body):null]);
    if(url.includes("/contacts/search"))return new Response(JSON.stringify({payload:[contact]}));
    return new Response(JSON.stringify({id:7,account_id:5,inbox_id:9,meta:{sender:{id:1,identifier:contact.identifier}}}));
  });
  assert.equal(await client.create(user,"Testing","feedback_or_other","Test message"),7);
  const body=requests[1][2];
  assert.equal(body.additional_attributes.wefix_environment,"uat");
  assert.equal(body.additional_attributes.wefix_subject,"[UAT] Testing");
  assert.match(body.message.content,/^\[WeFix UAT test ticket\]\nTest message$/);
});
