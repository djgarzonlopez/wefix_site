// Retained prototype, NOT registered by the hosting-only website.
// Revisit only in a separately reviewed full processing/auth migration.
// The incumbent restoration-capable photo tool remains the customer journey.
import express from "express";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";
import {engine,engineMedia,engineConfigured,operations} from "./engine.mjs";
import {esc,page} from "./ui.mjs";
export function registerProcessingPreview(app,{user,sameOrigin,noStore}) {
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
  
}
