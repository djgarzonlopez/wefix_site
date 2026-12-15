import {createHmac,randomUUID} from "node:crypto";
import {Unavailable} from "./provider.mjs";
export const operations=new Set(["dashboard","config","profile","photos","upload","orders","create-order","cancel-order","results","delete-photo","delete-result","credits","delete-photos","delete-uploads","report","waitlist","media","health"]);
const migrationOperations=new Set(["migration-start","migration-confirm"]);
const MAIL_OPERATION="email-signin-link";
const MAX_JSON=2*1024*1024,MAX_MEDIA=128*1024*1024;
export function engineConfigured(env=process.env) {
  try {
    const url=new URL(env.MAI_WEFIX_CONTROL_URL);
    return url.protocol==="https:"&&url.origin===env.MAI_WEFIX_CONTROL_URL&&!url.username&&!url.password &&
      typeof env.MAI_WEFIX_SERVICE_SECRET==="string"&&/^[!-~]{48,512}$/.test(env.MAI_WEFIX_SERVICE_SECRET);
  } catch{return false;}
}
async function raw(operation,user,input,env,fetchImpl) {
  if((!operations.has(operation)&&!migrationOperations.has(operation)&&operation!==MAIL_OPERATION)||!engineConfigured(env)||(!user&&!["waitlist","health",MAIL_OPERATION].includes(operation)))throw new Unavailable();
  const path="/internal/wefix/v1/"+operation;
  const body=JSON.stringify({identity:user?{subject:user.subject,email:user.email}:null,input});
  const timestamp=String(Math.floor(Date.now()/1000)),nonce=randomUUID();
  const signature=createHmac("sha256",env.MAI_WEFIX_SERVICE_SECRET).update(timestamp+"\n"+nonce+"\n"+path+"\n"+body).digest("hex");
  let response;
  try {
    response=await fetchImpl(env.MAI_WEFIX_CONTROL_URL+path,{method:"POST",redirect:"error",headers:{"content-type":"application/json","x-wefix-timestamp":timestamp,"x-wefix-nonce":nonce,"x-wefix-signature":signature},body,signal:AbortSignal.timeout(operation==="media"?120000:30000)});
  } catch {throw new Unavailable();}
  if(!response.ok) {
    await response.body?.cancel().catch(()=>{});
    const known=[400,402,403,404,409,413,429].includes(response.status);
    const err=new Error(known?"The request could not be completed. Check your account, credits and photo, then try again.":"Photo service unavailable");
    err.status=known?response.status:503;throw err;
  }
  return response;
}
export async function engine(operation,user,input={},env=process.env,fetchImpl=fetch) {
  if(operation==="media"||!operations.has(operation))throw new Unavailable();
  return jsonOperation(operation,user,input,env,fetchImpl);
}
export async function engineMigration(operation,user,input={},env=process.env,fetchImpl=fetch){
  if(!migrationOperations.has(operation)||!user)throw new Unavailable();
  return jsonOperation(operation,user,input,env,fetchImpl);
}
export async function sendSigninLink(email,token,env=process.env,fetchImpl=fetch){
  if(typeof email!=="string"||email.length>254||! /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||! /^[A-Za-z0-9_-]{43}$/.test(token))throw new Unavailable();
  return jsonOperation(MAIL_OPERATION,null,{email,token},env,fetchImpl);
}
async function jsonOperation(operation,user,input,env,fetchImpl){
  const response=await raw(operation,user,input,env,fetchImpl);
  if(!response.body)throw new Unavailable();
  const reader=response.body.getReader(),chunks=[];let size=0;
  try {
    while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>MAX_JSON)throw new Unavailable();chunks.push(Buffer.from(value));}
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch{throw new Unavailable();}finally{await reader.cancel().catch(()=>{});}
}
export async function engineMedia(user,kind,id,variant,env=process.env,fetchImpl=fetch){
  if(!["photo","result"].includes(kind)||!["full","thumb"].includes(variant)||!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id))throw Object.assign(new Error(),{status:404});
  const response=await raw("media",user,{kind,id,variant},env,fetchImpl);
  const type=response.headers.get("content-type"),length=Number(response.headers.get("content-length"));
  if(!["image/jpeg","image/png","image/webp"].includes(type)||!Number.isSafeInteger(length)||length<1||length>MAX_MEDIA||!response.body){
    await response.body?.cancel().catch(()=>{});throw new Unavailable();
  }
  return {body:response.body,type,length};
}
