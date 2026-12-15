import express from "express";
import pg from "pg";
import {timingSafeEqual,createHmac} from "node:crypto";
import {fileURLToPath} from "node:url";
import {sandboxConfig} from "./sandbox-config.mjs";
import {stripeClient} from "./stripe.mjs";
import {billingCandidate,registerBillingPreview} from "./billing-preview.mjs";
import {billingWorker} from "./billing-worker.mjs";
import {migratePurchases} from "./purchase-schema.mjs";
import {migrateAccountDeletion} from "./account-deletion.mjs";
import {migrateSandboxCredits} from "./sandbox-credit-ledger.mjs";
import {authorized,Telemetry} from "./telemetry.mjs";
const config=sandboxConfig();
const pool=new pg.Pool({host:"sandbox-db",port:5432,database:"wefix_sandbox",user:"wefix_sandbox",password:config.password,max:5,connectionTimeoutMillis:3000,statement_timeout:5000,query_timeout:6000});
const equal=(a,b)=>typeof a==="string"&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
const users=Object.freeze({
  alice:{id:"sandbox-alice",subject:"sandbox-alice",email:"alice@example.invalid"},
  bob:{id:"sandbox-bob",subject:"sandbox-bob",email:"bob@example.invalid"}
});
let worker,server;
try{
  const stripe=stripeClient(config.stripe);
  await stripe.account();
  for(const p of config.stripe.packages)await stripe.price(p);
  await migratePurchases(pool);await migrateAccountDeletion(pool);await migrateSandboxCredits(pool);
  const billing=billingCandidate(pool,config.origin);
  const app=express();app.disable("x-powered-by");app.set("trust proxy",false);
  const telemetry=new Telemetry();
  const noStore=res=>res.set({"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow"});
  app.use((req,res,next)=>{
    noStore(res);
    res.set({"Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Content-Security-Policy":"default-src 'self'; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'; form-action 'self'"});
    if(req.get("host")!=="localhost:3080"&&req.get("host")!=="sandbox:3000")return res.sendStatus(404);
    next();
  });
  const sameOrigin=(req,res,next)=>req.get("origin")===config.origin?next():res.sendStatus(403);
  const user=(req,res,next)=>{
    if(req.get("host")!=="localhost:3080")return res.sendStatus(404);
    const header=req.get("authorization")||"";
    let name="",password="";
    if(header.startsWith("Basic ")){const decoded=Buffer.from(header.slice(6),"base64").toString("utf8"),i=decoded.indexOf(":");name=decoded.slice(0,i);password=decoded.slice(i+1);}
    // Separate passwords derived from the local admission secret.
    const expected=createHmac("sha256",config.access).update("wefix-sandbox:"+name).digest("hex");
    if(!Object.hasOwn(users,name)||!equal(password,expected)){res.set("WWW-Authenticate",'Basic realm="WeFix local sandbox"');return res.sendStatus(401);}
    req.user=users[name];next();
  };
  app.get("/",user,(_req,res)=>res.redirect(303,"/billing/checkout"));
  app.get("/app",user,(_req,res)=>res.redirect(303,"/billing/history"));
  app.get("/help",user,(_req,res)=>res.type("text").send("Local Stripe sandbox. No customer support integration."));
  registerBillingPreview(app,{...billing,user,sameOrigin,noStore});
  for(const dir of ["assets","css","js"])app.use("/"+dir,user,express.static(fileURLToPath(new URL("../"+dir,import.meta.url)),{dotfiles:"deny",index:false,redirect:false}));
  app.get("/metrics",async(req,res)=>{
    if(req.url.includes("?")||!authorized(req,"MAI_METRICS_TOKEN"))return res.sendStatus(404);
    res.type("text/plain").send(telemetry.exposition()+await billing.exposition());
  });
  app.use((_req,res)=>res.sendStatus(404));
  app.use((_err,_req,res,_next)=>{if(!res.headersSent)res.sendStatus(503);else res.end();});
  worker=billingWorker({...billing,onError:()=>console.error("Sandbox billing worker error")});
  server=await new Promise((resolve,reject)=>{const s=app.listen(3000,"0.0.0.0",()=>resolve(s));s.once("error",reject);});
  worker.start();
  console.log("Local Stripe sandbox ready");
  let stopping=false;
  async function stop(){
    if(stopping)return;stopping=true;
    const closed=new Promise(resolve=>server.close(resolve));
    server.closeIdleConnections();
    await worker.stop();await closed;await pool.end();
  }
  for(const sig of ["SIGINT","SIGTERM"])process.once(sig,()=>{stop().catch(()=>{process.exitCode=1;});});
}catch{
  console.error("Sandbox startup failed; check admission, test account, prices and database");
  if(worker)await worker.stop();if(server)server.close();await pool.end();process.exitCode=1;
}
