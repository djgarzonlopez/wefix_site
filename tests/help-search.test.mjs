import {test} from "node:test";
import assert from "node:assert/strict";
import {rankSearch,searchTerms,indexRecord} from "../js/help-search.js";
import {projectHelp,cachedHelp} from "../server/help.mjs";
import {guideArticles,relatedArticles,ticketSuggestions,suggestedGuides} from "../server/guidance.mjs";
import {topics} from "../server/support.mjs";
const category={slug:"photos-and-quality",name:"Photos and quality",locale:"en",position:1};
const credits={slug:"credits-and-payments",name:"Credits and payments",locale:"en",position:2};
const account={slug:"privacy-and-account",name:"Privacy and account",locale:"en",position:3};
const article=(key,title,description,content,c=category,extra={})=>({
  slug:"wefix-"+key,title,description,content,category:c,position:10,status:"published",...extra
});
const data=projectHelp({payload:[category,credits,account]}, {payload:[
  article("upload-problems","Why won't my photo upload?","Fix HEIC and file-size errors","Export a JPEG copy. [Open help](https://example.invalid/invisible-link-secret)"),
  article("supported-photos","Which photos can I upload?","Supported formats","JPEG, PNG and WebP."),
  article("colourise-photo","Can I add colour to a black-and-white photo?","Colourisation guidance","Choose a style."),
  article("restore-a-photo","How do I restore an old photo?","Repair scratches","Preserve faces and details."),
  article("how-credits-work","How do credits work?","Balance and costs","Check the final credit history after a refund.",credits),
  article("failed-jobs","What happens to my credits if a job fails?","Returned credits after a failed job","Check the credit history.",credits),
  article("delete-account","How do I delete my account?","Account deletion","Check the scope first.",account),
  article("delete-photos","How do I delete uploads or results?","Delete a photo","Remove the unwanted file.",account),
  article("photo-privacy","Who can see my photos?","Privacy guidance","Keep private links private.",account,{status:"draft"}),
  article("report-content","Private foreign language article","Forbidden","Not public",{...account,locale:"es"}),
]});
const slugs=q=>rankSearch(data.searchIndex,q).map(a=>a.slug);
test("ranked search matches independent keywords, titles, spelling and natural questions",()=>{
  const uploadResults=slugs("upload photo");
  assert.deepEqual(new Set(uploadResults.slice(0,2)),new Set(["wefix-upload-problems","wefix-supported-photos"]));
  assert.deepEqual(uploadResults.slice(2),["wefix-delete-photos"]);
  assert.equal(slugs("Why won't my photo upload?")[0],"wefix-upload-problems");
  assert.equal(slugs("colorize black and white")[0],"wefix-colourise-photo");
  assert.equal(slugs("failed credits")[0],"wefix-failed-jobs");
  assert.equal(slugs("RESTORÁTION")[0],"wefix-restore-a-photo");
  assert.equal(slugs("delete account")[0],"wefix-delete-account");
  assert.deepEqual(slugs("nonexistentxyz"),[]);
  assert.deepEqual(slugs("how do I"),[]);
  assert.deepEqual(slugs("?!"),[]);
  assert.deepEqual(slugs("invisible-link-secret"),[]);
  assert.deepEqual(searchTerms("log-in"),["signin"]);
  assert.deepEqual(searchTerms("sign in"),["signin"]);
  assert.equal(searchTerms(Array(40).fill("abc").join(" ")).length,1);
});
test("deterministic ties and bounded search fields",()=>{
  const make=(slug,position)=>indexRecord({slug,position,title:"Restore photo",category:"Photos",description:"",body:""});
  const ranked=rankSearch([make("b",1),make("c",2),make("a",1)],"restore");
  assert.deepEqual(ranked.map(r=>r.slug),["a","b","c"]);
  assert.deepEqual(rankSearch([indexRecord({slug:"x",position:0,title:"640",category:"",description:"",body:""})],"4"),[]);
});
test("guides and suggestions link only to published local articles",()=>{
  assert.deepEqual(guideArticles(data,"upload").map(a=>a.slug),["wefix-upload-problems","wefix-supported-photos"]);
  assert.deepEqual(guideArticles(data,"privacy").map(a=>a.slug),["wefix-delete-photos","wefix-delete-account"]);
  for(const key of ["__proto__","constructor","missing"])assert.deepEqual(guideArticles(data,key),[]);
  assert.deepEqual(guideArticles(null,"privacy"),[]);
  const a=data.articles.find(x=>x.slug==="wefix-upload-problems");
  const related=relatedArticles(data,a);
  assert(related.length<=3);
  assert(related.some(x=>x.slug==="wefix-supported-photos"));
  assert(!related.some(x=>x.slug===a.slug));
  const html=ticketSuggestions(data,topics);
  assert.match(html,/data-support-guidance-topic="photos_and_quality"/);
  assert.match(html,/href="\/help\/articles\/wefix-upload-problems" target="_blank" rel="noopener noreferrer"/);
  assert(!html.includes("wefix-photo-privacy"));
  assert(!html.includes("wefix-report-content"));
  assert.match(html,/still send your ticket/);
  const empty=ticketSuggestions(null,topics);
  assert.match(empty,/Browse the Help Centre/);
  assert(!empty.includes("data-support-guidance-topic"));
  assert.equal(suggestedGuides({articles:[]}),"");
  assert(!suggestedGuides(data).includes("wefix-photo-privacy"));
  // A fresh worker has no cached articles. Reading this snapshot performs
  // no provider I/O and does not make the support form depend on Chatwoot HC.
  assert.equal(cachedHelp(),null);
});
