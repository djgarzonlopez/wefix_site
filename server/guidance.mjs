// Fixed public contexts mapped to the reviewed WeFix Chatwoot manifest.
// Never interpolate a customer-supplied article destination.
import {esc} from "./ui.mjs";
const guide=(title,...keys)=>Object.freeze({title,slugs:Object.freeze(keys.map(k=>"wefix-"+k))});
export const guides=Object.freeze({
  "getting-started":guide("First steps with WeFix","what-is-wefix","sign-in","upscale-a-photo"),
  "upload":guide("Uploading photos","upload-problems","supported-photos","scan-old-photos"),
  "restore":guide("Restoring and colourising photos","restore-a-photo","colourise-photo","understand-ai-results","scan-old-photos"),
  "upscale":guide("Enlarging photos","upscale-a-photo","choose-output-size","understand-ai-results"),
  "jobs":guide("Job progress and cancellation","processing-problems","cancel-job","failed-jobs","find-download-photos"),
  "credits":guide("Understanding credits and payments","how-credits-work","buying-credits","failed-jobs","waitlist-and-early-bird"),
  "downloads":guide("Finding and downloading photos","find-download-photos","processing-problems"),
  "account":guide("Account and sign-in","sign-in","delete-account","my-tickets"),
  "privacy":guide("Privacy and deleting photos","photo-privacy","delete-photos","delete-account","report-content"),
  "support":guide("Getting help","contact-support","my-tickets","report-content","report-result"),
});
const topicGuides=Object.freeze({
  access_or_sign_in:["account","getting-started"],
  photos_and_quality:["upload","restore","upscale"],
  orders_and_credits:["jobs","credits","downloads"],
  privacy_or_security:["privacy"],
  feedback_or_other:["support"],
});
export function guideArticles(data,context){
  if(!data||!Object.hasOwn(guides,context))return [];
  const published=new Map(data.articles.map(a=>[a.slug,a]));
  return guides[context].slugs.map(slug=>published.get(slug)).filter(Boolean);
}
export function relatedArticles(data,article){
  const found=new Map();
  for(const context of Object.keys(guides)){
    if(guides[context].slugs.includes(article.slug)){
      for(const a of guideArticles(data,context))if(a.slug!==article.slug)found.set(a.slug,a);
    }
  }
  for(const a of data.articles)if(a.slug!==article.slug&&a.category===article.category&&!found.has(a.slug))found.set(a.slug,a);
  return [...found.values()].slice(0,3);
}
export const articleLinks=(articles,newTab=false)=>"<ul>"+articles.map(a=>'<li><a href="/help/articles/'+esc(a.slug)+'"'+(newTab?' target="_blank" rel="noopener noreferrer"':'')+'>'+esc(a.title)+'</a></li>').join("")+"</ul>";
export function suggestedGuides(data){
  const contexts=Object.entries(guides).filter(([key])=>guideArticles(data,key).length);
  return contexts.length?'<section class="app-panel"><h2>Quick help</h2><ul class="guide-links">'+contexts.map(([key,g])=>'<li><a href="/help/guides/'+key+'">'+esc(g.title)+'</a></li>').join("")+'</ul></section>':"";
}
// Optional suggestions are made only from an already available public cache.
// They must not block submission or add provider I/O to an authenticated form.
export function ticketSuggestions(data,topics){
  const groups=[];
  for(const [key,label] of Object.entries(topics)){
    const articles=new Map();
    for(const context of topicGuides[key]||[])for(const a of guideArticles(data,context))articles.set(a.slug,a);
    const selected=[...articles.values()].slice(0,4);
    if(selected.length)groups.push('<div data-support-guidance-topic="'+esc(key)+'"><h3>'+esc(label)+'</h3>'+articleLinks(selected,true)+'</div>');
  }
  return '<aside class="app-panel" id="support-guidance-suggestions"><h2>'+(groups.length?'Suggested articles':'Help Centre')+'</h2>'+(groups.length?'<p>Choose a topic for suggested articles. Links open in a new tab so you can keep your ticket draft. You can still send your ticket without reading them.</p>':'<p>You can browse help or continue with your ticket.</p>')+groups.join("")+'<p><a href="/help" target="_blank" rel="noopener noreferrer">Browse the Help Centre (opens in a new tab)</a></p></aside>';
}
