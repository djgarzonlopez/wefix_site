// CI-only fixture injected into the disposable website container.
const category={slug:"getting-started",name:"Getting started",locale:"en",position:1};
const articles=[
  {slug:"wefix-ci-published",title:"A fixture help article",description:"CI fixture",
   content:"This is a **published** fixture.",status:"published",category,position:1},
  {slug:"wefix-ci-draft",title:"Private draft fixture",content:"CI_DRAFT_MUST_NOT_LEAK",
   status:"draft",category,position:2}
];
const original=globalThis.fetch;
globalThis.fetch=async (input,init)=>{
  const url=typeof input==="string"?input:input instanceof URL?input.href:input.url;
  if(url==="https://support.rogueterrapin.io/hc/wefix/en/categories")return Response.json({payload:[category]});
  if(url==="https://support.rogueterrapin.io/hc/wefix/en/articles")return Response.json({payload:articles});
  if(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//.test(url))return original(input,init);
  throw new Error("Unconfigured CI fixture request");
};
