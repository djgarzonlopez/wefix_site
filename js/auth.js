"use strict";
document.addEventListener("click",async event=>{
  const button=event.target.closest("[data-google-signin],[data-signout]");
  if(!button)return;
  button.disabled=true;
  const signout=button.hasAttribute("data-signout");
  try{
    const response=await fetch(signout?"/api/auth/sign-out":"/api/auth/sign-in/social",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json"},body:JSON.stringify(signout?{}:{provider:"google",callbackURL:button.hasAttribute("data-billing-signin")?"/billing/checkout":"/help/conversations",errorCallbackURL:"/sign-in?next=tickets&error=1"})});
    if(!response.ok)throw new Error();
    if(signout){location.assign("/help");return;}
    const data=await response.json(),target=new URL(data.url);
    if(target.origin!=="https://accounts.google.com")throw new Error();
    location.assign(target.href);
  }catch{const status=document.getElementById("auth-status");if(status)status.textContent="Sign-in is unavailable. Please try again.";else alert("Unable to sign out. Please try again.");button.disabled=false;}
});
