// CI-only fixture injected into the disposable website container.
const category={slug:"getting-started",name:"Getting started",locale:"en",position:1};
const photos={slug:"photos-and-quality",name:"Photos and quality",locale:"en",position:2};
const credits={slug:"credits-and-payments",name:"Credits and payments",locale:"en",position:3};
const articles=[
  {slug:"wefix-ci-published",title:"A fixture help article",description:"CI fixture",
   content:"This is a **published** fixture.",status:"published",category,position:1},
  {slug:"wefix-ci-draft",title:"Private draft fixture",content:"CI_DRAFT_MUST_NOT_LEAK",
   status:"draft",category,position:2},
  {slug:"wefix-upload-problems",title:"Why won't my photo upload?",description:"Fix HEIC and file-size errors",
   content:"Export a JPEG copy.",status:"published",category:photos,position:1},
  {slug:"wefix-supported-photos",title:"Which photos can I upload?",description:"Supported formats",
   content:"JPEG, PNG and WebP.",status:"published",category:photos,position:2},
  {slug:"wefix-colourise-photo",title:"Can I add colour to a black-and-white photo?",description:"Colourisation guidance",
   content:"Choose a colour style.",status:"published",category:photos,position:3},
  {slug:"wefix-how-credits-work",title:"How do credits work?",description:"Balance and costs",
   content:"Check your credit history.",status:"published",category:credits,position:1},
  {slug:"wefix-restore-a-photo",title:"Unpublished restoration fixture",content:"CI_RESTORE_DRAFT_MUST_NOT_LEAK",
   status:"draft",category:photos,position:4}
];
const original=globalThis.fetch;
globalThis.fetch=async (input,init)=>{
  const url=typeof input==="string"?input:input instanceof URL?input.href:input.url;
  if(url==="https://support.rogueterrapin.io/hc/wefix/en/categories")return Response.json({payload:[category,photos,credits]});
  if(url==="https://support.rogueterrapin.io/hc/wefix/en/articles")return Response.json({payload:articles});
  if(url==="https://api.stripe.com/v1/account"||url==="https://api.stripe.com/v1/prices/price_CiFixture"){
    const headers=new Headers(init?.headers);
    if(init?.method!=="GET"||headers.get("authorization")!=="Bearer sk_test_ciFixture"||headers.get("stripe-version")!=="2026-06-24.dahlia")throw Error("Invalid Stripe CI request");
    return Response.json(url.endsWith("/account")?{id:"acct_ciFixture"}:{id:"price_CiFixture",active:true,type:"one_time",unit_amount:100,currency:"eur",livemode:false,billing_scheme:"per_unit"});
  }
  if(/^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?\//.test(url))return original(input,init);
  throw new Error("Unconfigured CI fixture request");
};
