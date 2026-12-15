import {createHmac,randomUUID} from "node:crypto";
import {engineConfigured} from "./engine.mjs";
// Not part of the browser processing operation allowlist.
export async function allocateCredits(p,env=process.env,fetchImpl=fetch){
  const secret=env.MAI_WEFIX_CREDIT_SECRET;
  if(!engineConfigured(env)||! /^[!-~]{48,512}$/.test(secret||"")||secret===env.MAI_WEFIX_SERVICE_SECRET)
    throw new Error("Credit allocation unavailable");
  const path="/internal/wefix/v1/grant-credits",timestamp=String(Math.floor(Date.now()/1000)),nonce=randomUUID();
  const body=JSON.stringify({identity:{subject:p.subject,email:p.email},input:{purchase_id:p.id,credits:p.credits}});
  const signature=createHmac("sha256",secret).update(timestamp+"\n"+nonce+"\n"+path+"\n"+body).digest("hex");
  const response=await fetchImpl(env.MAI_WEFIX_CONTROL_URL+path,{method:"POST",redirect:"error",
    signal:AbortSignal.timeout(30000),headers:{"content-type":"application/json","x-wefix-timestamp":timestamp,
      "x-wefix-nonce":nonce,"x-wefix-signature":signature},body});
  if(!response.ok){await response.body?.cancel();throw new Error("Credit allocation unavailable");}
  const result=await response.json();
  if(result.purchase_id!==p.id||result.credits!==p.credits||!["granted","reversed"].includes(result.state))
    throw new Error("Unexpected allocation receipt");
  return result.state;
}
