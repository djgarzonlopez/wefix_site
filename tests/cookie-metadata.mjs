// Discard cookie values immediately. Do not retain or print response headers.
export function cookieMetadata(header,now=Date.now()){
  const [pair,...attributes]=String(header).split(";");
  const eq=pair.indexOf("=");
  if(eq<1)throw new Error("Malformed Set-Cookie");
  const name=pair.slice(0,eq).trim();
  if(!/^[A-Za-z0-9_.-]{1,128}$/.test(name))throw new Error("Unexpected cookie name");
  const map=new Map();
  for(const entry of attributes){
    const i=entry.indexOf("=");
    const key=(i<0?entry:entry.slice(0,i)).trim().toLowerCase();
    if(map.has(key))throw new Error("Duplicate cookie attribute");
    map.set(key,i<0?true:entry.slice(i+1).trim());
  }
  let maxAge=null;
  if(map.has("max-age")){
    const raw=map.get("max-age");
    if(typeof raw!=="string"||!/^[-]?\d+$/.test(raw))throw new Error("Malformed cookie expiry");
    maxAge=Number(raw);
    if(!Number.isSafeInteger(maxAge))throw new Error("Malformed cookie expiry");
  }else if(map.has("expires")){
    const expiry=Date.parse(map.get("expires"));
    if(!Number.isFinite(expiry))throw new Error("Malformed cookie expiry");
    maxAge=Math.ceil((expiry-now)/1000);
  }
  const sameSite=String(map.get("samesite")||"").toLowerCase();
  return Object.freeze({name,secure:map.has("secure"),httpOnly:map.has("httponly"),
    sameSite:["lax","strict","none"].includes(sameSite)?sameSite:"unspecified",
    hostOnly:!map.has("domain"),rootPath:map.get("path")==="/",maxAge});
}
export function checkOAuthCookies(cookies){
  // OAuth initiation is not a successful login. Only short-lived state
  // cookies may be created here; no session token or cache may be issued.
  if(!cookies.length||!cookies.some(c=>c.name==="__Secure-wefix.state"||c.name==="__Secure-wefix.oauth_state"))
    throw new Error("No recognized OAuth state cookie observed");
  for(const c of cookies){
    if(c.name!=="__Secure-wefix.state"&&c.name!=="__Secure-wefix.oauth_state")
      throw new Error("Unexpected cookie on OAuth initiation");
    if(!c.secure||!c.httpOnly||!c.hostOnly||!c.rootPath||c.sameSite!=="lax")
      throw new Error("OAuth cookie attributes do not meet website policy");
    if(c.maxAge===null||c.maxAge<=0||c.maxAge>900)
      throw new Error("OAuth cookie expiry exceeds 15-minute acceptance bound");
  }
  return cookies;
}
