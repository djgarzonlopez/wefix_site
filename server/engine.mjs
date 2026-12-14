import {createHmac,randomUUID} from "node:crypto";
import {Unavailable} from "./provider.mjs";
// Fixed server-to-server protocol; never forward browser cookies, arbitrary paths or headers.
export const operations=new Set(["config","profile","photos","upload","orders","create-order","cancel-order","results","delete-photo","delete-result","credits","delete-photos","report","waitlist","account-deletion-request"]);
export function engineConfigured(env=process.env) {
  try {
    const url=new URL(env.MAI_WEFIX_CONTROL_URL);
    return url.protocol==="https:"&&url.origin===env.MAI_WEFIX_CONTROL_URL&& !url.username&&!url.password &&
      typeof env.MAI_WEFIX_SERVICE_SECRET==="string"&&env.MAI_WEFIX_SERVICE_SECRET.length>=48;
  } catch{return false;}
}
export async function engine(operation,user,input={},env=process.env,fetchImpl=fetch) {
  if(!operations.has(operation)||!engineConfigured(env)||(!user&&operation!=="waitlist"))throw new Unavailable();
  const path="/internal/wefix/v1/"+operation;
  const body=JSON.stringify({identity:user?{subject:user.subject,email:user.email}:null,input});
  const timestamp=String(Math.floor(Date.now()/1000)),nonce=randomUUID();
  const signature=createHmac("sha256",env.MAI_WEFIX_SERVICE_SECRET).update(timestamp+"\n"+nonce+"\n"+path+"\n"+body).digest("hex");
  let response;
  try {
    response=await fetchImpl(env.MAI_WEFIX_CONTROL_URL+path,{method:"POST",redirect:"error",headers:{"content-type":"application/json","x-wefix-timestamp":timestamp,"x-wefix-nonce":nonce,"x-wefix-signature":signature},body,signal:AbortSignal.timeout(30000)});
    const data=await response.json();
    if(!response.ok) {
      const known=[400,403,404,409,413,429].includes(response.status);
      const err=new Error(known?"The request could not be completed. Check your account, credits and photo, then try again.":"Photo service unavailable");
      err.status=known?response.status:503;throw err;
    }
    return data;
  } catch(e){if(e.status)throw e;throw new Unavailable();}
}
