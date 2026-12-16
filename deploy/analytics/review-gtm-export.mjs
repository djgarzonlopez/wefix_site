import {buildPlan} from "./gtm-plan.mjs";
const kind=value=>typeof value==="string"?value.toLowerCase().replace(/_/g,""):"";
const array=value=>Array.isArray(value)?value:[];
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const scalar=value=>typeof value==="string"||typeof value==="boolean"||typeof value==="number"?String(value):null;
const nonempty=value=>value!==undefined&&(!Array.isArray(value)||value.length>0);
const validId=value=>typeof value==="string"&&/^\d+$/.test(value);

// Compare only the reviewed recipe. Unexpected native defaults or changed
// parameter shapes are differences requiring review, not silently trusted.
function normalizeParameter(p){
  if(!p||typeof p!=="object")throw new Error("invalid parameter");
  const type=kind(p.type);
  const result={type};
  if(Object.hasOwn(p,"key"))result.key=scalar(p.key);
  if(type==="list"){
    if(Object.hasOwn(p,"value")||Object.hasOwn(p,"map"))throw new Error("ambiguous list");
    result.list=normalizeList(p.list,false);
  }else if(type==="map"){
    if(Object.hasOwn(p,"value")||Object.hasOwn(p,"list"))throw new Error("ambiguous map");
    result.map=normalizeList(p.map,true);
  }else{
    if(Object.hasOwn(p,"list")||Object.hasOwn(p,"map"))throw new Error("ambiguous scalar");
    result.value=scalar(p.value);
    if(result.value===null)throw new Error("invalid parameter value");
  }
  for(const key of Object.keys(p)){
    if(!["type","key","value","list","map"].includes(key))throw new Error("unreviewed parameter field");
  }
  return result;
}
function normalizeList(list,sort){
  if(!Array.isArray(list))throw new Error("invalid parameter list");
  const normalized=list.map(normalizeParameter);
  if(sort){
    if(normalized.some(p=>typeof p.key!=="string")||new Set(normalized.map(p=>p.key)).size!==normalized.length)
      throw new Error("ambiguous parameter keys");
    normalized.sort((a,b)=>a.key.localeCompare(b.key));
  }
  return normalized;
}
function parametersMatch(actual,expected){
  try{return same(normalizeList(actual,true),normalizeList(expected,true));}catch{return false;}
}
function paramValue(params,key){
  const found=array(params).filter(p=>p?.key===key);
  return found.length===1?scalar(found[0].value):null;
}
function exactEvent(trigger,event){
  const filters=array(trigger?.customEventFilter);
  return kind(trigger?.type)==="customevent"&&filters.length===1&&kind(filters[0]?.type)==="equals"&&
    array(filters[0]?.parameter).length===2&&
    ["{{_event}}","{{Event}}"].includes(paramValue(filters[0].parameter,"arg0"))&&
    paramValue(filters[0].parameter,"arg1")===event&&
    !nonempty(trigger.filter)&&!nonempty(trigger.autoEventFilter)&&!nonempty(trigger.parameter);
}
function nativeCode(data){
  if(typeof data!=="string")return "";
  const parts=data.replace(/\r\n/g,"\n").split(/^___[A-Z0-9_]+___[ \t]*$/m);
  const marker=data.replace(/\r\n/g,"\n").match(/^___[A-Z0-9_]+___[ \t]*$/gm)||[];
  const sourceMarkers=marker.map(s=>s.trim()).filter(s=>s==="___SANDBOXED_JS_FOR_WEB_TEMPLATE___");
  if(sourceMarkers.length!==1||new Set(marker.map(s=>s.trim())).size!==marker.length)return "";
  const idx=marker.findIndex(s=>s.trim()==="___SANDBOXED_JS_FOR_WEB_TEMPLATE___");
  return parts[idx+1]?.trim()||"";
}
function analyticsConsent(tag){
  const c=tag.consentSettings;
  const types=array(c?.consentType?.list);
  return kind(c?.consentStatus)==="needed"&&kind(c?.consentType?.type)==="list"&&types.length===1&&
    ["template","string"].includes(kind(types[0].type))&&types[0].value==="analytics_storage";
}
function cleanTag(tag){
  return tag.paused!==true&&tag.liveOnly!==true&&!tag.scheduleStartMs&&!tag.scheduleEndMs&&
    !nonempty(tag.blockingTriggerId)&&!nonempty(tag.teardownTag)&&!nonempty(tag.monitoringMetadata);
}
function inventory(items,names,idKey,kindName,findings){
  const result=new Map();
  if(items.length!==names.length)findings.push(kindName+" inventory count differs from recipe");
  const seenIds=new Set();
  for(const item of items){
    if(!item||!names.includes(item.name)||result.has(item.name)){
      findings.push("Unexpected or duplicate "+kindName);
      continue;
    }
    if(idKey&&(!validId(item[idKey])||seenIds.has(item[idKey])))findings.push("Ambiguous "+kindName+" identifier");
    seenIds.add(item[idKey]);
    result.set(item.name,item);
  }
  for(const name of names)if(!result.has(name))findings.push("Missing "+kindName+": "+name);
  return result;
}

export function reviewExport(input,measurementId,consentSource,options={}){
  const plan=buildPlan(measurementId,options);
  const findings=[];
  const need=(condition,message)=>{if(!condition)findings.push(message);};
  const v=input?.containerVersion;
  if(input?.exportFormatVersion!==2||!v||typeof v!=="object"||Array.isArray(v))
    throw new Error("Provide a complete version-2 GTM JSON export");
  need(v.deleted!==true,"Container version is deleted");
  need(v.container?.publicId===plan.containerPublicId,"Container is not the explicitly selected destination");
  need(same(array(v.container?.usageContext).map(kind),["web"]),"Container is not web-only");
  need(!array(v.container?.domainName).some(d=>d!=="wefix.pics"),"Unexpected container domain");
  need(!array(v.container?.tagIds).some(id=>id!==plan.containerPublicId&&id!==measurementId&&!(typeof id==="string"&&/^GT-[A-Z0-9]+$/.test(id))),"Unexpected explicit Google destination");
  for(const field of ["zone","client","gtagConfig","transformation"]){
    need(!nonempty(v[field]),"Unreviewed container feature: "+field);
  }
  for(const field of ["tag","trigger","variable","customTemplate"]){
    need(Array.isArray(v[field]),"Missing export collection: "+field);
  }

  const tags=inventory(array(v.tag),[...plan.tags.map(t=>t.name),...plan.consentTemplate.instances.map(t=>t.name)],"tagId","tag",findings);
  const vars=inventory(array(v.variable),plan.variables.map(t=>t.name),"variableId","variable",findings);
  for(const expected of plan.variables){
    const actual=vars.get(expected.name);
    if(actual)need(actual.type===expected.type&&parametersMatch(actual.parameter,expected.parameter),
      "Variable differs: "+expected.name);
  }

  const triggers=array(v.trigger);
  const seenIds=new Set();
  for(const trigger of triggers){
    need(validId(trigger?.triggerId)&&!seenIds.has(trigger.triggerId),"Ambiguous trigger identifier");
    seenIds.add(trigger?.triggerId);
  }
  const used=new Set();
  for(const expected of plan.triggers){
    const matches=triggers.filter(t=>t?.name===expected.name);
    need(matches.length===1,"Missing or duplicate trigger: "+expected.name);
    if(matches.length!==1)continue;
    const event=expected.customEventFilter[0].parameter[1].value;
    const actual=matches[0];
    need(exactEvent(actual,event),"Trigger does not match exact event: "+expected.name);
    used.add(actual.triggerId);
    const wiring=plan.wiring.find(w=>w.trigger===expected.name);
    const eventTag=tags.get(wiring.tag);
    if(eventTag){
      need(same(array(eventTag.firingTriggerId),[actual.triggerId]),"Unexpected firing triggers: "+wiring.tag);
      need(same(array(eventTag.setupTag),[{tagName:wiring.setupTag,stopOnSetupFailure:true}]),"Incorrect Google setup sequencing: "+wiring.tag);
    }
  }
  for(const expected of plan.tags){
    const actual=tags.get(expected.name);
    if(!actual)continue;
    need(actual.type===expected.type,"Unexpected native tag type: "+expected.name);
    need(parametersMatch(actual.parameter,expected.parameter),"Native parameters differ: "+expected.name);
    need(analyticsConsent(actual),"Missing explicit analytics consent: "+expected.name);
    need(kind(actual.tagFiringOption)===kind(expected.tagFiringOption),"Unexpected firing frequency: "+expected.name);
    need(cleanTag(actual),"Unexpected tag scheduling or execution settings: "+expected.name);
    if(expected.type==="googtag"){
      need(!nonempty(actual.firingTriggerId)&&!nonempty(actual.setupTag),"Google tag has an independent trigger or setup");
    }
  }

  const init=tags.get("WF - Consent initialization");
  const withdraw=tags.get("WF - Consent withdrawal");
  if(init&&withdraw)need(init.type===withdraw.type&&typeof init.type==="string"&&/^cvt_\d+(?:_\d+)+$/.test(init.type),"Consent instances do not share one custom template type");
  for(const [tag,mode] of [[init,"initialize"],[withdraw,"withdraw"]]){
    if(!tag)continue;
    need(array(tag.parameter).length===1&&paramValue(tag.parameter,"mode")===mode,"Unexpected consent instance parameter: "+mode);
    need(kind(tag.consentSettings?.consentStatus)==="notneeded","Consent tag must run without additional consent: "+mode);
    need(cleanTag(tag)&&!nonempty(tag.setupTag)&&array(tag.firingTriggerId).length===1&&validId(tag.firingTriggerId[0]),"Unexpected consent execution settings: "+mode);
  }
  if(withdraw){
    const target=triggers.filter(t=>t?.triggerId===array(withdraw.firingTriggerId)[0]);
    need(target.length===1&&exactEvent(target[0],"wefix_consent_withdrawn"),"Withdrawal trigger is not the exact withdrawal event");
    if(target.length===1)used.add(target[0].triggerId);
  }
  if(init){
    const ref=array(init.firingTriggerId)[0];
    const target=triggers.filter(t=>t?.triggerId===ref);
    if(target.length){
      need(target.length===1&&kind(target[0].type)==="consentinit"&&!nonempty(target[0].filter)&&!nonempty(target[0].customEventFilter),"Initialization trigger is not unconditional consent initialization");
      if(target.length===1)used.add(ref);
    }
    // Some built-in trigger references are not exported as entities. No
    // hard-coded numeric ID is treated as proof; the UI check is mandatory.
    need(!withdraw||ref!==array(withdraw.firingTriggerId)[0],"Consent initialization and withdrawal share a trigger");
  }
  need(triggers.every(t=>used.has(t?.triggerId)),"Unreviewed or unreferenced trigger");
  const templates=array(v.customTemplate);
  need(templates.length===1&&templates[0]?.name==="WF - Consent","Unexpected custom template inventory");
  if(templates.length===1){
    const expected=typeof consentSource==="string"?consentSource.replace(/\r\n/g,"\n").trim():"";
    need(Boolean(expected)&&nativeCode(templates[0]?.templateData)===expected,"Exported consent template code differs from reviewed source");
  }

  return {
    result:findings.length?"DIFFERENCES_REQUIRE_REVIEW":"RECIPE_CHECKS_MATCH_MANUAL_REVIEW_REQUIRED",
    destinationScope:plan.destinationScope,
    findings:[...new Set(findings)],
    manualReview:[
      "Verify the complete workspace export (not a partial selection) and the actual unpublished/published version.",
      "Verify the native consent initialization built-in trigger and both custom instances' template binding in the GTM UI.",
      "Review actual template permissions and native parameter schema; unexpected fields require reconciliation.",
      "Check all Google tag destinations, GA4 property identity, enhanced measurement, advertising settings and approved retention.",
      "Complete isolated Google script and network acceptance, FIX-19 approval and the separate activation review."
    ]
  };
}
