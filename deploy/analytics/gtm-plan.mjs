// Offline, reviewable GTM workspace recipe. No Google API calls or publication.
import {productionContainer} from "../../server/analytics.mjs";
export const expectedContainer=productionContainer;
const measurementPattern=/^G-[A-Z0-9]{6,20}$/;
export function buildPlan(measurementId) {
  if(typeof measurementId!=="string"||!measurementPattern.test(measurementId)||measurementId==="G-XXXXXXXXXX")throw new Error("Provide the actual WeFix GA4 measurement ID");
  const consent={consentStatus:"needed",consentType:{type:"list",list:[{type:"template",value:"analytics_storage"}]}};
  const template=(key,value)=>({type:"template",key,value});
  const variable=(name,key)=>({name,type:"v",parameter:[template("name",key),{type:"integer",key:"dataLayerVersion",value:"2"}]});
  const events=[
    {source:"wefix_page_view",destination:"page_view",trigger:"WF - Landing page view"},
    {source:"photo_tool_open_requested",destination:"photo_tool_open_requested",trigger:"WF - Photo tool CTA"},
    {source:"waitlist_joined",destination:"waitlist_joined",trigger:"WF - Waitlist joined"}
  ];
  const eventTag=event=>({
    name:"WF - GA4 "+event.destination,type:"gaawe",
    parameter:[template("measurementIdOverride",measurementId),template("eventName",event.destination),{type:"list",key:"eventSettingsTable",list:[
      {type:"map",map:[template("parameter","page_location"),template("parameterValue","{{WF - Page location}}")]},
      {type:"map",map:[template("parameter","page_referrer"),template("parameterValue","{{WF - Page referrer}}")]}
    ]}],consentSettings:consent,tagFiringOption:"oncePerEvent"
  });
  return {
    containerPublicId:expectedContainer,
    measurementId,
    // These are API-shaped workspace entities, not a Google-exported import archive.
    variables:[variable("WF - Page location","page_location"),variable("WF - Page referrer","page_referrer")],
    triggers:events.map(event=>({name:event.trigger,type:"customEvent",customEventFilter:[{type:"equals",parameter:[template("arg0","{{_event}}"),template("arg1",event.source)]}]})),
    tags:[
      {name:"WF - Google tag",type:"googtag",parameter:[template("tagId",measurementId),{type:"list",key:"configSettingsTable",list:[
        {type:"map",map:[template("parameter","send_page_view"),template("parameterValue","false")]},
        {type:"map",map:[template("parameter","allow_google_signals"),template("parameterValue","false")]},
        {type:"map",map:[template("parameter","allow_ad_personalization_signals"),template("parameterValue","false")]},
        {type:"map",map:[template("parameter","cookie_domain"),template("parameterValue","none")]},
        {type:"map",map:[template("parameter","cookie_expires"),template("parameterValue","15552000")]},
        {type:"map",map:[template("parameter","cookie_update"),template("parameterValue","false")]},
        {type:"map",map:[template("parameter","page_location"),template("parameterValue","https://wefix.pics/")]},
        {type:"map",map:[template("parameter","page_referrer"),template("parameterValue","")]}
      ]}],consentSettings:consent,tagFiringOption:"oncePerLoad"},
      ...events.map(eventTag)
    ],
    // Resolve these in the actual workspace. Google allocates numeric IDs.
    wiring:events.map(event=>({trigger:event.trigger,tag:"WF - GA4 "+event.destination,setupTag:"WF - Google tag",stopOnSetupFailure:true})),
    // A native consent tag is intentionally not an API-shaped entity until
    // the destination workspace allocates a custom template type and ID.
    consentTemplate:{
      source:"deploy/analytics/consent-template.js",
      field:{name:"mode",type:"text",allowedValues:["initialize","withdraw"]},
      permissions:{get_cookies:["__Host-wefix_analytics_v1"],access_consent:{write:["analytics_storage","ad_storage","ad_user_data","ad_personalization"]}},
      instances:[
        {name:"WF - Consent initialization",mode:"initialize",trigger:"Consent Initialization - All Pages",additionalConsent:"none"},
        {name:"WF - Consent withdrawal",mode:"withdraw",trigger:"wefix_consent_withdrawn",additionalConsent:"none"}
      ]
    },
    proposedPrivacySettings:{requiresFix19Approval:true,eventDataRetentionMonths:2,resetUserDataOnNewActivity:false,preferenceLifetimeDays:180,analyticsCookieLifetimeDays:180,renewAnalyticsCookiesOnVisit:false},
    requiredManualReview:[
      "Verify native tag template fields against an actual export from this workspace.",
      "Install both reviewed native consent template instances before any measurement tags; no queued browser grant.",
      "Require analytics_storage on every tag; advertising stays denied.",
      "Disable enhanced measurement, Google signals, advertising, user-provided data and automatic page views.",
      "Approve proposed retention/cookie settings and verify the actual cookies, expiration and destination.",
      "Inspect actual network payload and verify page_view, CTA intent and successful waitlist response; no automatic click/form collection.",
      "Do not publish or open source policy gate before FIX-19 approval."
    ]
  };
}
