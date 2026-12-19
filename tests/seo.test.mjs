import test from "node:test";
import assert from "node:assert/strict";
import {isIndexableOrigin,isDraftLegalHtml,robotsTxt,sitemapXml,headMeta,breadcrumbs,articleLd} from "../server/seo.mjs";
import {publicHelpPage} from "../server/ui.mjs";

test("only the canonical production origin is indexable",()=>{
  assert.equal(isIndexableOrigin("https://wefix.pics"),true);
  for(const o of ["https://uat.wefix.pics","http://localhost:3000","https://www.wefix.pics"])assert.equal(isIndexableOrigin(o),false);
});

test("robots.txt blocks everything off production and private routes on production",()=>{
  assert.equal(robotsTxt(false),"User-agent: *\nDisallow: /\n");
  const prod=robotsTxt(true);
  for(const p of ["/api/","/app","/billing/","/sign-in","/help/conversations","/account"])assert.match(prod,new RegExp("^Disallow: "+p.replace(/\//g,"\\/")+"$","m"));
  assert.match(prod,/^Sitemap: https:\/\/wefix\.pics\/sitemap\.xml$/m);
});

test("sitemap lists home, help, categories with articles, articles and given pages",()=>{
  const help={categories:[{slug:"uploads",name:"Uploads"},{slug:"empty",name:"Empty"}],
    articles:[{slug:"photo-wont-upload",title:"Why won't my photo upload?",category:"uploads"}]};
  const xml=sitemapXml(help,["/terms.html"]);
  for(const p of ["/","/terms.html","/help","/help/categories/uploads","/help/articles/photo-wont-upload"])
    assert.ok(xml.includes("<loc>https://wefix.pics"+p+"</loc>"),p);
  assert.ok(!xml.includes("/help/categories/empty"));
  const fallback=sitemapXml(null);
  assert.ok(fallback.includes("<loc>https://wefix.pics/</loc>")&&!fallback.includes("/help"));
});

test("draft legal pages are detected by the draft banner",()=>{
  assert.equal(isDraftLegalHtml('<p class="draft-banner">Draft</p>'),true);
  assert.equal(isDraftLegalHtml("<h1>Privacy policy</h1>"),false);
});

test("head metadata is indexable only with a canonical on the production origin",()=>{
  const head=headMeta({title:"Uploads | WeFix",description:"Upload help & tips",canonical:"/help/categories/uploads",indexable:true});
  assert.match(head,/<meta name="robots" content="index,follow">/);
  assert.match(head,/<link rel="canonical" href="https:\/\/wefix\.pics\/help\/categories\/uploads">/);
  assert.match(head,/<meta name="description" content="Upload help &amp; tips">/);
  assert.match(head,/property="og:url" content="https:\/\/wefix\.pics\/help\/categories\/uploads"/);
  assert.match(headMeta({title:"x",canonical:"/help",indexable:false}),/content="noindex,follow"/);
  const search=headMeta({title:"x",description:"d",indexable:true});
  assert.match(search,/content="noindex,follow"/);assert.doesNotMatch(search,/canonical/);
});

test("JSON-LD is escaped so content cannot close the script element",()=>{
  const a={slug:"s",title:"</script><script>alert(1)</script>",description:"d"};
  const head=headMeta({title:"t",canonical:"/help/articles/s",indexable:true,jsonLd:[articleLd(a),breadcrumbs([["Home","/"],["Help Centre","/help"]])]});
  assert.equal((head.match(/<\/script>/g)||[]).length,2);
  const blocks=[...head.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map(m=>JSON.parse(m[1]));
  assert.equal(blocks[0]["@type"],"Article");assert.equal(blocks[0].headline,a.title);
  assert.equal(blocks[1].itemListElement[1].item,"https://wefix.pics/help");
});

test("public help pages carry head metadata; signed-in pages stay private",()=>{
  const head=headMeta({title:"Help Centre | WeFix",canonical:"/help",indexable:true});
  assert.ok(publicHelpPage("Help Centre","<h1>Help</h1>",false,head).includes('<link rel="canonical" href="https://wefix.pics/help">'));
  const signed=publicHelpPage("Help Centre","<h1>Help</h1>",true,head);
  assert.ok(!signed.includes("canonical"));assert.match(signed,/noindex,nofollow/);
});
