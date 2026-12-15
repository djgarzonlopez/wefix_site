import MarkdownIt from "markdown-it";
import {indexRecord} from "../js/help-search.js";
import {BASE,PORTAL} from "./config.mjs";
import {Unavailable,items,jsonRequest,slugOK,text} from "./provider.mjs";
const md = new MarkdownIt("commonmark",{html:false,linkify:false}).disable("image");
md.validateLink = href => /^(https:\/\/|mailto:|\/(?!\/)|#)/i.test(href) && !/[\u0000-\u0020\\]/.test(href);
export const markdown = content => md.render(content);
const position = v => Number.isInteger(v) && v>=0 ? v : 100000;
export function projectHelp(categories,articles) {
  const mapped=new Map();
  for(const c of items(categories,500)) {
    if(c.locale==="en" && slugOK(c.slug) && text(c.name,200)) mapped.set(c.slug,{slug:c.slug,name:text(c.name,200),description:text(c.description,1000),position:position(c.position)});
  }
  const published=new Map();
  for(const a of items(articles,500)) {
    if(a.status!=="published" || a.category?.locale!=="en" || !mapped.has(a.category.slug) ||
      !slugOK(a.slug) || !text(a.title,200) || typeof a.content!=="string" || a.content.length>65536) continue;
    published.set(a.slug,{slug:a.slug,title:text(a.title,200),description:text(a.description,1000),content:a.content,category:a.category.slug,position:position(a.position)});
  }
  const order=(a,b)=>a.position-b.position || (a.name||a.title).localeCompare(b.name||b.title);
  const sorted=[...published.values()].sort(order);
  // Index rendered human-readable Markdown text, not link destinations or
  // image URLs. This is built only when the published cache is refreshed.
  const searchIndex=sorted.map(a=>indexRecord({
    slug:a.slug,title:a.title,description:a.description,
    category:mapped.get(a.category).name,position:a.position,
    body:md.parse(a.content,{}).filter(t=>t.type==="inline")
      .flatMap(t=>(t.children||[]).filter(c=>["text","code_inline"].includes(c.type)).map(c=>c.content)).join(" ").slice(0,12000),
  }));
  return {categories:[...mapped.values()].sort(order),articles:sorted,searchIndex};
}
let cached=null,expires=0,inflight=null;
export function cachedHelp(){
  if(process.env.CHATWOOT_BASE_URL!==BASE||process.env.CHATWOOT_HELP_CENTRE_PORTAL_SLUG!==PORTAL)return null;
  return !inflight&&Date.now()<expires?cached:null;
}
export async function getHelp(fetchImpl=fetch) {
  if(process.env.CHATWOOT_BASE_URL!==BASE || process.env.CHATWOOT_HELP_CENTRE_PORTAL_SLUG!==PORTAL) throw new Unavailable();
  if(Date.now()<expires) { if(!cached) throw new Unavailable(); return cached; }
  if(!inflight) inflight=(async()=>{
    try {
      const [c,a]=await Promise.all(["categories","articles"].map(r=>jsonRequest(BASE+"/hc/"+PORTAL+"/en/"+r,{headers:{accept:"application/json"}},fetchImpl)));
      cached=projectHelp(c,a); expires=Date.now()+300000; return cached;
    } catch { cached=null; expires=Date.now()+15000; throw new Unavailable(); }
    finally {inflight=null;}
  })();
  return inflight;
}
