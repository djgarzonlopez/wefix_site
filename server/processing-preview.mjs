// Retained prototype, NOT registered by the hosting-only website.
// Revisit only in a separately reviewed full processing/auth migration.
// The incumbent restoration-capable photo tool remains the customer journey.
import express from "express";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";
import {engine,engineMedia,engineMigration,operations} from "./engine.mjs";
import {fileURLToPath} from "node:url";
import {readFile} from "node:fs/promises";
export function registerProcessingPreview(app,{user,sameOrigin,noStore,nativeEmailEnabled=false,accountMigrationEnabled=false,billingPreviewEnabled=false}) {
  app.get("/app",async(_req,res)=>{
    noStore(res);
    const html=await readFile(fileURLToPath(new URL("./photo-tool.html",import.meta.url)),"utf8");
    let document=nativeEmailEnabled?html.replace('id="email-signin-form" hidden','id="email-signin-form"'):html;
    if(billingPreviewEnabled)document=document.replace('<p class="small">Buying credits opens at launch.</p>','<p class="row"><a class="btn" href="/billing/checkout">Buy credits (sandbox)</a> <a class="btn ghost" href="/billing/history">Purchase history</a></p>');
    res.type("html").send(document);
  });
  app.post("/api/wefix/profile",sameOrigin,user,express.json({limit:"16kb"}),async(req,res)=>{
    if(!req.is("application/json")||!req.body||Object.keys(req.body).length) return res.sendStatus(400);
    const profile=await engine("profile",req.user,{});
    res.json({credits:profile.credits,email:req.user.email});
  });
  if(accountMigrationEnabled)for(const action of ["start","confirm"]){
    app.post("/api/account/migration/"+action,sameOrigin,user,express.json({limit:"2kb"}),async(req,res)=>{
      if(!req.is("application/json")||!req.body||typeof req.body!=="object"||Array.isArray(req.body))return res.sendStatus(400);
      const keys=Object.keys(req.body);
      if(action==="start"?keys.length!==0:keys.length!==1||keys[0]!=="code"||typeof req.body.code!=="string"||! /^[A-Za-z0-9_-]{43}$/.test(req.body.code))return res.sendStatus(400);
      res.json(await engineMigration("migration-"+action,req.user,action==="start"?{}:{code:req.body.code}));
    });
  }
  const engineOps=new Set([...operations].filter(x=>!["waitlist","media","health","profile"].includes(x)));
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
