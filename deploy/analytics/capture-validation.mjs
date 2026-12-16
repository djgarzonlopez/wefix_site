// Operator-only capture validation. Never forwards GA measurement requests.
const productionContainers=new Set(["GTM-KP4VPD6Z","GTM-583CV4N8"]);
const expectedEvents=new Set(["page_view","photo_tool_open_requested","waitlist_joined","user_engagement"]);
const canonical="https://wefix.pics/";
const syntheticMarker="analytics-uat@example.invalid";

export function testDestination(container,measurement) {
  if(typeof container!=="string"||!/^GTM-[A-Z0-9]{4,20}$/.test(container)||productionContainers.has(container))
    throw new Error("A separate test GTM container is required");
  if(typeof measurement!=="string"||!/^G-[A-Z0-9]{6,20}$/.test(measurement)||measurement==="G-XXXXXXXXXX")
    throw new Error("A separate test GA4 measurement ID is required");
  return Object.freeze({container,measurement});
}
export function googleRequest(raw,destination) {
  let url;
  try {url=new URL(raw);} catch {return "blocked";}
  if(url.protocol!=="https:"||url.port||url.username||url.password||url.hash)return "blocked";
  const host=url.hostname,path=url.pathname;
  if(host==="www.googletagmanager.com"&&["/gtm.js","/gtag/js","/gtag/destination"].includes(path)){
    const ids=url.searchParams.getAll("id");
    const required=path==="/gtm.js"?destination.container:destination.measurement;
    return ids.length===1&&ids[0]===required?"script":"blocked";
  }
  if((host==="www.googletagmanager.com"||host==="google-analytics.com"||host.endsWith(".google-analytics.com"))&&
      ["/g/collect","/j/collect","/collect"].includes(path))return "capture";
  return "blocked";
}
function unique(params,key) {
  const values=params.getAll(key);
  if(values.length>1)throw new Error("Duplicate measurement field: "+key);
  return values[0]??"";
}
function inspect(params,measurement) {
  if(unique(params,"tid")!==measurement)throw new Error("Unexpected measurement destination");
  const event=unique(params,"en");
  if(!expectedEvents.has(event))throw new Error("Unexpected measurement event");
  if(unique(params,"dl")!==canonical||unique(params,"dr")!=="")throw new Error("Unsanitized page context");
  for(const [key,value] of params) {
    // All values are synthetic in this harness. Reject personal-data fields,
    // extra custom dimensions and the known fixture marker; never log values.
    if(/^(?:uid|user_id|user_data|em|ph|up\.|upn\.|up_|ep\.(?!page_location$|page_referrer$|engagement_time_msec$)|epn\.(?!engagement_time_msec$))/i.test(key))
      throw new Error("Unexpected personal/custom measurement field");
    if(value.includes(syntheticMarker)||value.includes(encodeURIComponent(syntheticMarker))||value.includes("analytics-uat%40example.invalid")||value.includes("uat-private-marker"))
      throw new Error("Fixture data leaked to measurement");
    if(key==="ep.page_location"&&value!==canonical||key==="ep.page_referrer"&&value!=="")
      throw new Error("Unsanitized custom page context");
  }
  return event;
}
export function captureEvents(raw,body,destination) {
  if(googleRequest(raw,destination)!=="capture")throw new Error("Not an allowed capture endpoint");
  if(typeof body!=="string"||body.length>65536)throw new Error("Unexpected measurement payload");
  const query=new URL(raw).searchParams;
  const lines=body?body.split(/\r?\n/).filter(Boolean):[""];
  if(!lines.length||lines.length>100)throw new Error("Unexpected measurement batch");
  return lines.map(line=>{
    const params=new URLSearchParams(query);
    for(const [key,value] of new URLSearchParams(line))params.append(key,value);
    return inspect(params,destination.measurement);
  });
}
