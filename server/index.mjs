import express from "express";
import {toNodeHandler} from "better-auth/node";
import {createHmac,timingSafeEqual,randomUUID} from "node:crypto";
import {fileURLToPath} from "node:url";
import path from "node:path";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";
import {auth,pool,identity} from "./auth.mjs";
import {origin,required,releaseIdentity,validateReleaseIdentity} from "./config.mjs";
validateReleaseIdentity();
import {getHelp,markdown} from "./help.mjs";
import {SupportClient,topics,admitted} from "./support.mjs";
import {Unavailable,NotFound,validId,slugOK} from "./provider.mjs";
import {engine,engineMedia,engineConfigured,operations} from "./engine.mjs";
import {esc,page,helpNav,signIn,contactNote} from "./ui.mjs";
import {Telemetry,authorized,logsConfigured} from "./telemetry.mjs";
const root=fileURLToPath(new URL("../",import.meta.url));
const app=express();app.disable("x-powered-by");
app.set("trust proxy",false);
const authHandler=toNodeHandler(auth);
const telemetry=new Telemetry();
const routeGroup=p=>p.startsWith("/api/auth/")?"auth":p.startsWith("/help/conversations")?"support":p.startsWith("/help")?"help":(p.startsWith("/api/wefix/")||p.startsWith("/api/wefix-media/"))?"processing":p.startsWith("/api/waitlist")?"waitlist":p.startsWith("/app")?"app":"website";
app.use((req,res,next)=>{
  const started=performance.now(),group=routeGroup(req.path);
  // Retain the incumbent public waitlist only on the marketing page.
  const legacyWaitlist=req.path==="/"||req.path==="/index.html"?" https://djgl.lol/wefix/api/waitlist":"";
  res.set({"X-Content-Type-Options":"nosniff","X-Frame-Options":"DENY","Referrer-Policy":"no-referrer","Permissions-Policy":"camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'"+legacyWaitlist+"; form-action 'self'; base-uri 'none'; frame-ancestors 'none'; object-src 'none'"});
  res.on("finish",()=>{
    if(req.path==="/metrics"||req.path.startsWith("/metrics/")||req.path==="/healthz"||req.path==="/readyz"||req.path.startsWith("/health/"))return;
    const line=telemetry.observe(group,res.statusCode,performance.now()-started,logsConfigured());
    if(line)console.log(line);
  });
  next();
});
function noStore(res){res.set({"Cache-Control":"no-store","X-Robots-Tag":"noindex, nofollow"});}
const sameOrigin=(req,res,next)=>req.get("origin")===origin?next():res.status(403).send("Origin not allowed");
const authRoutes=new Map([["/api/auth/sign-in/social","POST"],["/api/auth/callback/google","GET"],["/api/auth/sign-out","POST"],["/api/auth/error","GET"]]);
app.all("/api/auth/*splat",(req,res,next)=>{
  noStore(res);
  if(authRoutes.get(req.path)!==req.method)return res.sendStatus(404);
  if(req.method==="POST"&&req.get("origin")!==origin)return res.sendStatus(403);
  return authHandler(req,res);
});
app.use(express.urlencoded({extended:false,limit:"64kb",parameterLimit:16}));
// JSON is parsed only on the explicit API route, after session and origin checks.
async function user(req,res,next) {
  noStore(res);
  const u=await identity(req);
  if(!u) {
    if(req.path.startsWith("/api/"))return res.status(401).json({error:"Please sign in"});
    return res.redirect(303,"/sign-in?next="+(req.path.startsWith("/help/conversations")?"tickets":"app"));
  }
  req.user=u;next();
}
const csrf=u=>createHmac("sha256",required("BETTER_AUTH_SECRET")).update("wefix-support-csrf-v1:"+u.sessionId).digest("hex");
const safeEqual=(a,b)=>typeof a==="string"&&Buffer.byteLength(a)===Buffer.byteLength(b)&&timingSafeEqual(Buffer.from(a),Buffer.from(b));
function verifyForm(req,res,next){if(req.get("origin")!==origin||!safeEqual(req.body?.csrf,csrf(req.user)))return res.sendStatus(403);next();}
const nonce=()=>randomUUID();
const field=(v,min,max)=>typeof v==="string"&&v.trim().length>=min&&v.trim().length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(v)?v.trim():null;
// Bounded in-process support mutation guard. Database-backed limits/receipts are a launch gate for multi-replica deployment.
const limits=new Map(),receipts=new Map(),busy=new Set();
const readLimits=new Map();let supportReads=0;
async function readSupport(req,fn){const now=Date.now();for(const [k,v] of readLimits)if(v.until<now)readLimits.delete(k);const id=req.user.id;const state=readLimits.get(id)||{count:0,until:now+600000};if(state.count>=60||readLimits.size>=2048||supportReads>=4)throw Object.assign(new Error(),{status:429});state.count++;readLimits.set(id,state);supportReads++;try{return await fn();}finally{supportReads--;}}
async function mutate(req,kind,fn) {
  const now=Date.now(),id=req.user.id,n=req.body.nonce;
  if(typeof n!=="string"||!/^[a-f0-9-]{36}$/.test(n))throw Object.assign(new Error(),{status:400});
  for(const [k,v] of receipts)if(v<now)receipts.delete(k);
  for(const [k,v] of limits)if(v.until<now)limits.delete(k);
  const key=id+":"+kind,receipt=id+":"+n;
  const state=limits.get(key)||{count:0,until:now+600000};
  if(busy.has(id)||busy.size>=4||receipts.has(receipt)||state.count>=(kind==="create"?3:10)||receipts.size>=8192||limits.size>=2048)throw Object.assign(new Error(),{status:429});
  state.count++;limits.set(key,state);receipts.set(receipt,now+600000);busy.add(id);
  try{return await fn();}finally{busy.delete(id);}
}
const hidden=u=>'<input type="hidden" name="csrf" value="'+csrf(u)+'"><input type="hidden" name="nonce" value="'+nonce()+'">';
const ticketPage=(title,body)=>page(title,helpNav("tickets")+body,{privatePage:true});
const supportForm=(action,u,body)=>'<form method="post" class="stack" action="'+action+'">'+hidden(u)+body+'</form>';
const articleCard=a=>'<article class="app-panel"><h3><a href="/help/articles/'+esc(a.slug)+'">'+esc(a.title)+'</a></h3><p>'+esc(a.description)+'</p></article>';
app.get("/help",async(req,res)=>{
  const data=await getHelp();const q=typeof req.query.q==="string"?req.query.q.trim().slice(0,100):"";
  const results=data.articles.filter(a=>[a.title,a.description,a.content].join(" ").toLowerCase().includes(q.toLowerCase()));
  const content=q?'<h2>Search results</h2>'+(results.map(articleCard).join("")||"<p>No articles match your search.</p>"):
    '<div class="help-grid">'+data.categories.map(c=>'<article class="app-panel"><h2><a href="/help/categories/'+esc(c.slug)+'">'+esc(c.name)+'</a></h2><p>'+esc(c.description)+'</p><p>'+data.articles.filter(a=>a.category===c.slug).length+' articles</p></article>').join("")+'</div>';
  res.send(page("Help Centre",helpNav()+'<h1>How can we help?</h1><form action="/help" method="get" class="search"><label for="q">Search help articles</label><input id="q" name="q" value="'+esc(q)+'" maxlength="100"><button class="btn">Search</button></form>'+content+contactNote()));
});
app.get("/help/categories/:slug",async(req,res)=>{
  if(!slugOK(req.params.slug))throw new NotFound();
  const data=await getHelp(),c=data.categories.find(c=>c.slug===req.params.slug);
  if(!c)throw new NotFound();
  res.send(page(c.name,helpNav()+'<p><a href="/help">All categories</a></p><h1>'+esc(c.name)+'</h1><p>'+esc(c.description)+'</p>'+data.articles.filter(a=>a.category===c.slug).map(articleCard).join("")+contactNote()));
});
app.get("/help/articles/:slug",async(req,res)=>{
  if(!slugOK(req.params.slug))throw new NotFound();
  const data=await getHelp(),a=data.articles.find(a=>a.slug===req.params.slug);
  if(!a)throw new NotFound();
  res.send(page(a.title,helpNav()+'<p><a href="/help/categories/'+esc(a.category)+'">Back to category</a></p><article class="article"><h1>'+esc(a.title)+'</h1>'+markdown(a.content)+'</article>'+contactNote()));
});
app.get("/help/conversations",user,async(req,res)=>{
  const records=await readSupport(req,()=>new SupportClient().list(req.user));
  res.send(ticketPage("My Tickets",'<h1>My Tickets</h1><p>View your conversations with WeFix Support.</p><p><a class="btn" href="/help/conversations/new">New ticket</a></p>'+(records.map(r=>'<article class="app-panel"><h2><a href="/help/conversations/'+r.id+'">'+esc(r.subject)+'</a></h2><p>'+esc(r.status)+'</p><p>'+esc(r.preview)+'</p></article>').join("")||"<p>You have no support tickets yet.</p>")));
});
app.get("/help/conversations/new",user,(req,res)=>{
  if(!admitted())throw new Unavailable();
  res.send(ticketPage("New ticket",'<h1>Contact support</h1><p>Do not include passwords, payment details or sensitive photos.</p>'+supportForm("/help/conversations/new",req.user,'<label for="subject">Subject</label><input id="subject" name="subject" required maxlength="120"><label for="topic">Topic</label><select id="topic" name="topic" required>'+Object.entries(topics).map(([v,l])=>'<option value="'+v+'">'+esc(l)+'</option>').join("")+'</select><label for="message">Message</label><textarea id="message" name="message" rows="7" required maxlength="4000"></textarea><button class="btn">Send ticket</button>')));
});
app.post("/help/conversations/new",user,verifyForm,async(req,res)=>{
  const subject=field(req.body.subject,3,120),message=field(req.body.message,3,4000),topic=req.body.topic;
  if(!subject||!message||!Object.hasOwn(topics,topic))return res.status(400).send(ticketPage("Check your message",'<p>Please complete all fields.</p><a href="/help/conversations/new">Try again</a>'));
  const id=await mutate(req,"create",()=>new SupportClient().create(req.user,subject,topic,message));
  res.redirect(303,"/help/conversations/"+id);
});
function ticketId(req){const raw=req.params.id;if(!/^\d{1,10}$/.test(raw)||!validId(Number(raw)))throw new NotFound();return Number(raw);}
app.get("/help/conversations/:id",user,async(req,res)=>{
  const id=ticketId(req),before=req.query.before===undefined?undefined:Number(req.query.before);
  const r=await readSupport(req,()=>new SupportClient().thread(req.user,id,before));
  const body='<p><a href="/help/conversations">Back to My Tickets</a></p><h1>'+esc(r.subject)+'</h1><p>'+esc(r.status)+'</p>'+(r.older?'<p><a href="?before='+r.older+'">Older messages</a></p>':'')+(before?'<p><a href="/help/conversations/'+id+'">Latest messages</a></p>':'')+r.messages.map(m=>'<article class="app-panel"><strong>'+(m.author==="customer"?"You":"WeFix Support")+'</strong><p class="message">'+esc(m.content)+'</p></article>').join("")+
    (r.resolved?"":supportForm("/help/conversations/"+id+"/reply",req.user,'<label for="message">Reply</label><textarea id="message" name="message" required maxlength="4000" rows="5"></textarea><button class="btn">Send reply</button>'))+
    supportForm("/help/conversations/"+id+"/status",req.user,'<input type="hidden" name="status" value="'+(r.resolved?"open":"resolved")+'"><button class="btn quiet">'+(r.resolved?"Reopen ticket":"Resolve ticket")+'</button>');
  res.send(ticketPage(r.subject,body));
});
app.post("/help/conversations/:id/reply",user,verifyForm,async(req,res)=>{
  const id=ticketId(req),message=field(req.body.message,1,4000);if(!message)return res.sendStatus(400);
  await mutate(req,"reply",()=>new SupportClient().reply(req.user,id,message));res.redirect(303,"/help/conversations/"+id);
});
app.post("/help/conversations/:id/status",user,verifyForm,async(req,res)=>{
  const id=ticketId(req);if(!["open","resolved"].includes(req.body.status))return res.sendStatus(400);
  await mutate(req,"status",()=>new SupportClient().status(req.user,id,req.body.status));res.redirect(303,"/help/conversations/"+id);
});
app.get("/sign-in",async(req,res)=>{
  noStore(res);const next=req.query.next==="tickets"?"/help/conversations":"/app";
  if(await identity(req))return res.redirect(303,next);
  res.send(signIn(next,Boolean(req.query.error)));
});
app.get("/app",user,(req,res)=>{
  const body='<h1>Fix a photo</h1><p>Signed in as '+esc(req.user.email)+' · <button class="link-button" data-signout>Sign out</button></p><p><a href="/help">Help Centre</a></p>'+
    (engineConfigured()?'<div id="processor"><p id="app-status" role="status">Loading your account…</p><p>Credits: <strong id="balance">—</strong></p><form id="upload-form" class="app-panel stack"><label for="photo">Choose a photo (JPEG, PNG or WebP, up to 25 MB)</label><input type="file" id="photo" accept="image/jpeg,image/png,image/webp" required><label><input type="checkbox" id="consent" required> I own or have permission to edit this photo and consent to processing it under the <a href="/privacy.html">privacy policy</a>.</label><button class="btn" type="submit">Upload</button></form><section class="app-panel"><h2>Choose output size</h2><form id="order-form" class="stack"><label for="original">Your photo</label><select id="original" required></select><label for="target">Size</label><select id="target"><option value="2x">2×</option><option value="4x">4×</option><option value="4k">4K</option></select><p id="cost"></p><button class="btn">Fix this photo</button></form></section><h2>Recent jobs</h2><div id="jobs"></div><h2>Your originals</h2><div id="originals"></div><h2>My photos</h2><div id="results"></div><p><button id="delete-all" class="btn quiet" type="button">Delete all WeFix photos</button></p><h2>Credit history</h2><div id="credit-history"></div><p>To request account deletion, <a href="/help/conversations/new">contact support</a>.</p></div><script src="/js/app.js" defer></script>':'<section class="app-panel"><h2>Photo processing is not available yet</h2><p>Your account is ready. Processing will become available when the production service is connected.</p></section>');
  res.send(page("Fix a photo",body,{privatePage:true}));
});
const engineOps=new Set([...operations].filter(x=>!["waitlist","media","health"].includes(x)));
const uploadUsers=new Set();
function apiBody(req,res,next){if(!engineOps.has(req.params.operation))return res.sendStatus(404);if(req.params.operation!=="upload")return express.json({limit:"16kb"})(req,res,next);const id=req.user.id;if(uploadUsers.has(id)||uploadUsers.size>=2)return res.sendStatus(429);uploadUsers.add(id);const release=()=>uploadUsers.delete(id);res.once("finish",release);res.once("close",release);return express.json({limit:"36mb"})(req,res,next);}
app.get("/api/wefix-media/:kind/:id/:variant",user,async(req,res)=>{const media=await engineMedia(req.user,req.params.kind,req.params.id,req.params.variant);res.set({"Content-Type":media.type,"Content-Length":String(media.length),"Cache-Control":"private, no-store","Cross-Origin-Resource-Policy":"same-origin"});try{await pipeline(Readable.fromWeb(media.body),res);}catch{res.destroy();}});
app.post("/api/wefix/:operation",sameOrigin,user,apiBody,async(req,res)=>{
  if(!engineOps.has(req.params.operation))return res.sendStatus(404);
  if(!req.is("application/json")||!req.body||typeof req.body!=="object"||Array.isArray(req.body))return res.sendStatus(400);
  res.json(await engine(req.params.operation,req.user,req.body));
});
app.post("/api/waitlist",sameOrigin,async(req,res)=>{
  noStore(res);
  if(req.body?.website)return res.json({ok:true});
  if(typeof req.body?.email!=="string"||req.body.email.length>254||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(req.body.email)||req.body.consent!=="on")return res.sendStatus(400);
  res.json(await engine("waitlist",null,{email:req.body.email,consent:true}));
});
// Local deployment readiness is independent of the processing engine, Chatwoot
// and remote telemetry. /readyz retains the separate integration status.
app.get("/health/live",(_req,res)=>res.json({status:"ok",...releaseIdentity}));
app.get("/health/ready",async(req,res)=>{
  noStore(res);
  try{
    await pool.query('SELECT 1 FROM "user" LIMIT 1');
    await pool.query('SELECT 1 FROM "session" LIMIT 1');
    await pool.query('SELECT 1 FROM "account" LIMIT 1');
    await pool.query('SELECT 1 FROM "verification" LIMIT 1');
  }catch{return res.status(503).json({status:"unavailable"});}
  const id=req.get("x-request-id");
  if(typeof id==="string"&&/^[A-Za-z0-9._:-]{8,128}$/.test(id)){
    console.log(JSON.stringify({schemaVersion:1,timestamp:new Date().toISOString(),level:"info",
      event:"health.ready",...releaseIdentity,environment:process.env.MAI_LOGS_ENVIRONMENT||"production",
      requestId:id,attributes:{status:"ok"}}));
  }
  res.json({status:"ok",...releaseIdentity});
});
app.get("/healthz",(_req,res)=>res.json({status:"ok",serviceName:"wefix-website"}));
app.get("/readyz",async(_req,res)=>{
  noStore(res);try{await pool.query('SELECT 1 FROM "user" LIMIT 1');await pool.query('SELECT 1 FROM "session" LIMIT 1');}
  catch{return res.status(503).json({status:"unavailable"});}
  let processing=false;try{const health=await engine("health",null);processing=health.status==="ok"&&health.open===true;}catch{}
  const tickets=admitted();
  res.status(processing&&tickets?200:503).json({status:processing&&tickets?"ok":"incomplete",serviceName:"wefix-website",processing:processing?"ready":"incomplete",tickets:tickets?"configured":"incomplete"});
});
app.get("/metrics",(req,res)=>{
  noStore(res);
  if(!authorized(req,"MAI_METRICS_TOKEN")||req.url.includes("?"))return res.sendStatus(404);
  res.type("text/plain").send(telemetry.exposition());
});
app.post("/metrics/events",(req,res)=>{
  noStore(res);
  if(!authorized(req,"MAI_LOGS_TOKEN")||req.url.includes("?")||req.headers["transfer-encoding"]||
     ![undefined,"0"].includes(req.headers["content-length"]))return res.sendStatus(404);
  res.type("application/json").send(telemetry.drain());
});
for(const p of ["/assets","/css","/js"]) app.use(p,express.static(path.join(root,p.slice(1)),{dotfiles:"deny",index:false,redirect:false}));
for(const file of ["index.html","privacy.html","terms.html","acceptable-use.html","robots.txt","sitemap.xml","404.html"])app.get(file==="index.html"?"/":"/"+file,(_req,res)=>res.sendFile(path.join(root,file)));
app.get("/index.html",(_req,res)=>res.sendFile(path.join(root,"index.html")));
app.use((req,res)=>{
  if((req.method==="GET"||req.method==="HEAD")&&!req.path.startsWith("/api/")&&!req.path.startsWith("/help/"))
    return res.status(404).sendFile(path.join(root,"404.html"));
  res.status(404).send(page("Not found",'<h1>Page not found</h1><p><a href="/">Return home</a></p>'));
});
app.use((err,req,res,next)=>{
  if(res.headersSent)return next(err);
  const status=err instanceof NotFound?404:err.status===413?413:[400,402,403,404,409,429].includes(err.status)?err.status:503;
  noStore(res);
  if(req.path.startsWith("/api/"))return res.status(status).json({error:status===404?"Not found":status===429?"Please try again later":"Unable to complete the request"});
  res.status(status).send(page(status===404?"Not found":"Temporarily unavailable",'<h1>'+(status===404?"Page not found":status===429?"Please try again later":"We could not complete that request")+'</h1><p><a href="/help">Return to Help Centre</a> or email <a href="mailto:support@wefix.pics">support@wefix.pics</a>.</p>',{privatePage:req.path.startsWith("/help/conversations")}));
});
const server=app.listen(Number(process.env.PORT||3000),"0.0.0.0",()=>console.log(JSON.stringify({event:"ready",service:"wefix-website",product:"wefix"})));
server.requestTimeout=60000;server.headersTimeout=15000;
for(const signal of ["SIGTERM","SIGINT"])process.on(signal,()=>server.close(()=>pool.end().finally(()=>process.exit(0))));
