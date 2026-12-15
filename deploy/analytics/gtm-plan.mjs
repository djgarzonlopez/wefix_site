// Offline, reviewable GTM workspace recipe. No Google API calls or publication.
export const expectedContainer="GTM-KP4VPD6Z";
const measurementPattern=/^G-[A-Z0-9]{6,20}$/;
export function buildPlan(measurementId) {
  if(typeof measurementId!=="string"||!measurementPattern.test(measurementId)||measurementId==="G-XXXXXXXXXX")throw new Error("Provide the actual WeFix GA4 measurement ID");
  const consent={consentStatus:"needed",consentType:{type:"list",list:[{type:"template",value:"analytics_storage"}]}};
  const template=(key,value)=>({type:"template",key,value});
  const variable=(name,key)=>({name,type:"v",parameter:[template("name",key),{type:"integer",key:"dataLayerVersion",value:"2"}]});
  return {
    containerPublicId:expectedContainer,
    measurementId,
    // These are API-shaped workspace entities, not a Google-exported import archive.
    variables:[variable("WF - Page location","page_location"),variable("WF - Page referrer","page_referrer")],
    triggers:[{name:"WF - Landing page view",type:"customEvent",customEventFilter:[{type:"equals",parameter:[template("arg0","{{_event}}"),template("arg1","wefix_page_view")]}]}],
    tags:[
      {name:"WF - Google tag",type:"googtag",parameter:[template("tagId",measurementId),{type:"list",key:"configSettingsTable",list:[
        {type:"map",map:[template("parameter","send_page_view"),template("parameterValue","false")]},
        {type:"map",map:[template("parameter","allow_google_signals"),template("parameterValue","false")]},
        {type:"map",map:[template("parameter","allow_ad_personalization_signals"),template("parameterValue","false")]},
        {type:"map",map:[template("parameter","page_location"),template("parameterValue","https://wefix.pics/")]},
        {type:"map",map:[template("parameter","page_referrer"),template("parameterValue","")]}
      ]}],consentSettings:consent,tagFiringOption:"oncePerLoad"},
      {name:"WF - GA4 page_view",type:"gaawe",parameter:[template("measurementIdOverride",measurementId),template("eventName","page_view"),{type:"list",key:"eventSettingsTable",list:[
        {type:"map",map:[template("parameter","page_location"),template("parameterValue","{{WF - Page location}}")]},
        {type:"map",map:[template("parameter","page_referrer"),template("parameterValue","{{WF - Page referrer}}")]}
      ]}],consentSettings:consent,tagFiringOption:"oncePerEvent"}
    ],
    // Resolve these in the actual workspace. Google allocates numeric IDs.
    wiring:{trigger:"WF - Landing page view",tag:"WF - GA4 page_view",setupTag:"WF - Google tag",stopOnSetupFailure:true},
    requiredManualReview:[
      "Verify native tag template fields against an actual export from this workspace.",
      "Install reviewed Consent Initialization template; deny by default, grant analytics only for exact accepted first-party preference.",
      "Require analytics_storage on both tags; advertising stays denied.",
      "Disable enhanced measurement, Google signals, advertising, user-provided data and automatic page views.",
      "Inspect actual network payload and confirm one page_view per consented clean landing.",
      "Do not publish or open source policy gate before FIX-19 approval."
    ]
  };
}
