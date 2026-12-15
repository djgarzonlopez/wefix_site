import {timingSafeEqual} from "node:crypto";
export const groups=["auth","support","help","processing","waitlist","app","website"];
const classes=["2xx","3xx","4xx","5xx","other"],bounds=[0.01,0.05,0.1,0.25,0.5,1,2.5,5,10,30];
const tokenShape=/^[A-Za-z0-9_-]{32,128}$/;
export function authorized(req,key,env=process.env) {
  const token=env[key],others=["MAI_METRICS_TOKEN","MAI_LOGS_TOKEN","BETTER_AUTH_SECRET","MAI_WEFIX_SERVICE_SECRET","GOOGLE_CLIENT_SECRET","CHATWOOT_API_ACCESS_TOKEN"].filter(k=>k!==key);
  if(!tokenShape.test(token||"")||others.some(k=>env[k]===token))return false;
  const header=req.headers.authorization;
  const count=req.rawHeaders.filter((v,i)=>i%2===0&&v.toLowerCase()==="authorization").length;
  return count===1&&typeof header==="string"&&Buffer.byteLength(header)===Buffer.byteLength("Bearer "+token)&&timingSafeEqual(Buffer.from(header),Buffer.from("Bearer "+token));
}
export class Telemetry {
  constructor(clock=Date.now) {
    this.clock=clock;this.started=clock();this.counts=new Map(groups.flatMap(g=>classes.map(c=>[g+":"+c,0])));
    this.hist=new Map(groups.map(g=>[g,{b:bounds.map(()=>0),count:0,sum:0}]));
    this.logs=[];this.dropped=0;this.lastNs=0n;
  }
  observe(group,status,durationMs,logsEnabled,requestId) {
    if(!groups.includes(group)||!Number.isInteger(status)||status<100||status>599||!Number.isFinite(durationMs)||durationMs<0)return;
    const c=status>=200?Math.floor(status/100)+"xx":"other",key=group+":"+c;
    this.counts.set(key,this.counts.get(key)+1);
    const h=this.hist.get(group),s=durationMs/1000;h.count++;h.sum+=s;
    bounds.forEach((v,i)=>{if(s<=v)h.b[i]++;});
    const line=JSON.stringify({schema:1,event:"http_response",operation:group,status,...(typeof requestId==="string"&&/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(requestId)?{requestId}:{}),duration_ms:Math.min(3600000,Math.round(durationMs))});
    if(logsEnabled){
      const now=this.clock();let ns=BigInt(now)*1000000n;if(ns<=this.lastNs)ns=this.lastNs+1n;this.lastNs=ns;
      this.prune(now);
      if(this.logs.length>=1024){this.logs.shift();this.dropped++;}
      this.logs.push({at:now,ns,line});
    }
    return line;
  }
  prune(now=this.clock()){while(this.logs.length&&now-this.logs[0].at>=60000){this.logs.shift();this.dropped++;}}
  drain(){
    this.prune();
    // nanosecond timestamps exceed JS Number precision; encode the integer
    // directly in the private JSON wire contract consumed by Python.
    return "["+this.logs.splice(0,128).map(r=>"["+r.ns.toString()+","+JSON.stringify(r.line)+"]").join(",")+"]";
  }
  exposition(){
    const out=["# TYPE wefix_website_http_requests_total counter"];
    for(const [k,v] of this.counts){const [g,c]=k.split(":");out.push('wefix_website_http_requests_total{route_group="'+g+'",status_class="'+c+'"} '+v);}
    out.push("# TYPE wefix_website_http_duration_seconds histogram");
    for(const [g,h] of this.hist){
      bounds.forEach((v,i)=>out.push('wefix_website_http_duration_seconds_bucket{route_group="'+g+'",le="'+String(v)+'"} '+h.b[i]));
      out.push('wefix_website_http_duration_seconds_bucket{route_group="'+g+'",le="+Inf"} '+h.count,'wefix_website_http_duration_seconds_count{route_group="'+g+'"} '+h.count,'wefix_website_http_duration_seconds_sum{route_group="'+g+'"} '+h.sum);
    }
    out.push("# TYPE wefix_website_log_dropped_total counter","wefix_website_log_dropped_total "+this.dropped,"# TYPE wefix_website_uptime_seconds gauge","wefix_website_uptime_seconds "+Math.max(0,(this.clock()-this.started)/1000));
    return out.join("\n")+"\n";
  }
}
export function logsConfigured(env=process.env){const t=env.MAI_LOGS_TOKEN;return tokenShape.test(t||"")&&["MAI_METRICS_TOKEN","BETTER_AUTH_SECRET","MAI_WEFIX_SERVICE_SECRET","GOOGLE_CLIENT_SECRET","CHATWOOT_API_ACCESS_TOKEN"].every(k=>env[k]!==t);}
