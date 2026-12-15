import {createHmac,randomUUID} from "node:crypto";
import {engineConfigured} from "./engine.mjs";
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export function erasureConfigured(env=process.env){
  const key=env.MAI_WEFIX_ERASURE_SECRET;
  return engineConfigured(env)&&typeof key==="string"&&/^[!-~]{48,512}$/.test(key)&&key!==env.MAI_WEFIX_SERVICE_SECRET&&key!==env.MAI_WEFIX_CREDIT_SECRET;
}
export async function eraseRemote(request,env=process.env,fetchImpl=fetch){
  if(!erasureConfigured(env)||typeof request.id!=="string"||!uuid.test(request.id)||request.id==="00000000-0000-0000-0000-000000000000"||
    typeof request.subject!=="string"||!(/^[A-Za-z0-9_-]{1,255}$/.test(request.subject)||/^email:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(request.subject))||
    typeof request.email!=="string"||request.email.length>254||! /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(request.email))throw new Error("Erasure unavailable");
  const path="/internal/wefix/v1/erase-account",timestamp=String(Math.floor(Date.now()/1000)),nonce=randomUUID();
  const body=JSON.stringify({identity:{subject:request.subject,email:request.email},input:{request_id:request.id}});
  const signature=createHmac("sha256",env.MAI_WEFIX_ERASURE_SECRET).update(timestamp+"\n"+nonce+"\n"+path+"\n"+body).digest("hex");
  let response;
  try{
    response=await fetchImpl(env.MAI_WEFIX_CONTROL_URL+path,{method:"POST",redirect:"error",signal:AbortSignal.timeout(60000),
      headers:{"content-type":"application/json","x-wefix-timestamp":timestamp,"x-wefix-nonce":nonce,"x-wefix-signature":signature},body});
  }catch{throw new Error("Erasure unavailable");}
  if(!response.ok){await response.body?.cancel().catch(()=>{});throw new Error("Erasure unavailable");}
  const reader=response.body?.getReader();
  if(!reader)throw new Error("Erasure unavailable");
  let size=0;const chunks=[];
  try{
    while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>4096)throw Error();chunks.push(Buffer.from(value));}
    const result=JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if(result.request_id!==request.id||!["complete","processing"].includes(result.state))throw Error();
    return result.state;
  }catch{throw new Error("Unexpected erasure receipt");}finally{await reader.cancel().catch(()=>{});}
}
