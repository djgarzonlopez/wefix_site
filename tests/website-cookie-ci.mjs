// Run only against the existing disposable final-image acceptance server.
// No OAuth callback, real account, provider call or external URL navigation.
import {cookieMetadata,checkOAuthCookies} from "./cookie-metadata.mjs";
const base="http://127.0.0.1:8082";
const origin="https://wefix.pics";
for(const path of ["/","/index.html","/privacy.html","/cookies.html","/help","/help/conversations","/billing/checkout"]){
  const res=await fetch(base+path,{redirect:"manual"});
  if(![200,303,302,401].includes(res.status))throw new Error("Unexpected anonymous response: "+path);
  if(res.headers.getSetCookie().length)throw new Error("Anonymous route emitted cookies: "+path);
  if((res.headers.get("content-security-policy")||"").includes("googletagmanager.com"))
    throw new Error("Dormant analytics expanded CSP: "+path);
  await res.body?.cancel();
}
const res=await fetch(base+"/api/auth/sign-in/social",{
  method:"POST",redirect:"manual",headers:{Origin:origin,"Content-Type":"application/json"},
  body:JSON.stringify({provider:"google",callbackURL:"/help/conversations"})
});
if(res.status!==200)throw new Error("OAuth initiation smoke failed");
let destination;
try{destination=new URL((await res.json()).url);}catch{throw new Error("Missing OAuth destination");}
if(destination.origin!=="https://accounts.google.com"||destination.searchParams.get("redirect_uri")!==origin+"/api/auth/callback/google")
  throw new Error("Unexpected OAuth destination");
const metadata=checkOAuthCookies(res.headers.getSetCookie().map(c=>cookieMetadata(c)));
console.log("WEFIX_COOKIE_INVENTORY=PASS "+JSON.stringify({anonymousRoutesSetCookies:false,oauthInitiation:metadata}));
