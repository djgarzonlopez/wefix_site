// Search engine metadata for the server-rendered website. Only the canonical
// production origin is indexable; every other host (UAT, local, CI) is
// noindex and disallowed in robots.txt as a second layer behind its gate.
import {ORIGIN} from "./config.mjs";
import {esc} from "./ui.mjs";

export const SITE_NAME="WeFix";
export const DEFAULT_IMAGE=ORIGIN+"/assets/img/og.png";
export const isIndexableOrigin=value=>value===ORIGIN;
export const absolute=pathname=>ORIGIN+(pathname.startsWith("/")?pathname:"/"+pathname);

// Draft legal pages carry the draft banner; they stay out of the index and
// the sitemap until the banner is removed on sign-off.
export const isDraftLegalHtml=html=>/class="draft-banner"/.test(html);

// Pages that must never be indexed, even on production.
export const PRIVATE_PREFIXES=["/api/","/app","/billing/","/sign-in","/help/conversations","/account"];

export function robotsTxt(indexable){
  if(!indexable)return "User-agent: *\nDisallow: /\n";
  return "User-agent: *\n"+PRIVATE_PREFIXES.map(p=>"Disallow: "+p+"\n").join("")+"Allow: /\n\nSitemap: "+absolute("/sitemap.xml")+"\n";
}

export function sitemapXml(help,publicPages=[]){
  const paths=["/",...publicPages];
  if(help){
    paths.push("/help");
    const used=new Set(help.articles.map(a=>a.category));
    for(const c of help.categories)if(used.has(c.slug))paths.push("/help/categories/"+c.slug);
    for(const a of help.articles)paths.push("/help/articles/"+a.slug);
  }
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'+
    [...new Set(paths)].map(p=>"  <url><loc>"+esc(absolute(p))+"</loc></url>\n").join("")+"</urlset>\n";
}

// JSON-LD is embedded as data, so "<" is escaped to stop it closing the tag.
const ldJson=value=>JSON.stringify(value).replace(/</g,"\\u003c");

export function breadcrumbs(items){
  return {"@context":"https://schema.org","@type":"BreadcrumbList",itemListElement:items.map(([name,pathname],i)=>({
    "@type":"ListItem",position:i+1,name,item:absolute(pathname)}))};
}
export function articleLd(article){
  return {"@context":"https://schema.org","@type":"Article",headline:article.title,description:article.description||undefined,
    mainEntityOfPage:absolute("/help/articles/"+article.slug),image:DEFAULT_IMAGE,
    publisher:{"@type":"Organization",name:SITE_NAME,url:ORIGIN}};
}

// Head tags for a public page. Without a canonical path the page is treated
// as non-canonical (search results, error pages) and is noindex.
export function headMeta({title,description="",canonical=null,indexable=false,jsonLd=[]}={}){
  const index=indexable&&canonical!==null;
  let tags='<meta name="robots" content="'+(index?"index,follow":"noindex,follow")+'">';
  if(description)tags+='<meta name="description" content="'+esc(description)+'">';
  if(canonical!==null){
    const url=absolute(canonical);
    tags+='<link rel="canonical" href="'+esc(url)+'">'+
      '<meta property="og:type" content="website"><meta property="og:site_name" content="'+SITE_NAME+'">'+
      '<meta property="og:title" content="'+esc(title)+'">'+(description?'<meta property="og:description" content="'+esc(description)+'">':'')+
      '<meta property="og:url" content="'+esc(url)+'"><meta property="og:image" content="'+DEFAULT_IMAGE+'">'+
      '<meta name="twitter:card" content="summary_large_image">';
  }
  for(const block of jsonLd)tags+='<script type="application/ld+json">'+ldJson(block)+'</script>';
  return tags;
}
