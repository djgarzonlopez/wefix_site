import {validSupportReference,ticketPath} from "./support-reference.mjs";
export const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// Match the existing marketing website chrome; regression tests compare links
// and branding with index.html. Relative landing anchors become root anchors.
const header="<header class=\"site-header\">\n    <div class=\"wrap\">\n      <a class=\"brand\" href=\"/\" aria-label=\"WeFix home\"><img src=\"/assets/wordmark.svg\" width=\"106\" height=\"40\" alt=\"WeFix\"></a>\n      <nav class=\"nav\" aria-label=\"Main\">\n        <a href=\"/#what\">What it does</a>\n        <a href=\"/#examples\">Examples</a>\n        <a href=\"/#how\">How it works</a>\n        <a href=\"/#pricing\">Pricing</a>\n        <a href=\"/#waitlist\">Early bird</a>\n        <a href=\"/#faq\">Questions</a>\n        <a class=\"help-entry\" href=\"/help\" aria-current=\"page\">Help Centre</a>\n        <a class=\"btn\" href=\"/app\">Upload a photo</a>\n      </nav>\n    </div>\n  </header>";
const footer="<footer class=\"site-footer\">\n    <div class=\"wrap\">\n      <p class=\"legal\">© WeFix. Company details to be added before launch.</p>\n      <nav aria-label=\"Footer\">\n        <a href=\"/#what\">What it does</a>\n        <a href=\"/#pricing\">Pricing</a>\n        <a href=\"/#faq\">Questions</a>\n        <a href=\"/help\">Help Centre</a>\n        <a href=\"/privacy.html\">Privacy</a>\n        <a href=\"/terms.html\">Terms</a>\n      </nav>\n    </div>\n  </footer>";
// Shared signed-in chrome across the photo tool, Help Centre and billing.
export function accountHeader(active="fix",local=false){
  const href=local?"":"/app";
  const link=(key,url,label)=>'<a data-app-nav="'+key+'" href="'+url+'"'+(active===key?' aria-current="page"':'')+'>'+label+(key==="account"?'<span class="wefix-nav-credit" data-nav-credit hidden></span>':'')+'</a>';
  return '<header class="wefix-account-header"><div class="wrap wefix-account-row"><a class="brand" href="/app" aria-label="WeFix home"><img src="/assets/wordmark.svg" width="106" height="40" alt="WeFix"></a><nav class="wefix-account-tabs" aria-label="Account">'+link("fix",href+"#/fix","Fix a photo")+link("account",href+"#/account","Account")+link("help","/help","Help Centre")+'</nav><div class="wefix-account-actions"><a class="btn" href="/billing/checkout">Buy credits</a><button type="button" class="btn ghost" data-signout>Sign out</button></div></div></header>';
}
export function accountSubnav(active="overview",local=false){
  const href=local?"":"/app";
  return '<nav class="wefix-account-subnav" aria-label="Account sections">'+[["overview",href+"#/account","Overview"],["settings",href+"#/account/settings","Settings"],["cards",href+"#/account/cards","Payment methods"],["buy","/billing/checkout","Buy credits"],["history","/billing/history","Purchase history"]].map(([key,url,label])=>'<a data-account-nav="'+key+'" href="'+url+'"'+(active===key?' aria-current="page"':'')+'>'+label+'</a>').join("")+'</nav>';
}
function accountOverview(user,mode){
  return '<section class="view" id="preview-account" hidden aria-labelledby="preview-account-title"><div class="wrap narrow-wide wefix-account-content"><h1 id="preview-account-title">Account</h1>'+accountSubnav("overview",true)+
    '<div data-account-view="overview"><div class="panel"><h2>Credits</h2><p class="wefix-credit-total" id="account-credits" role="status">Loading…</p><a class="btn" href="/billing/checkout">Buy credits</a></div><div class="panel"><h2>Purchase history</h2><p>View payments and receipts.</p><a href="/billing/history">View purchases</a></div></div>'+
    '<div data-account-view="settings" hidden><div class="panel"><h2>Profile</h2><dl><dt>Name</dt><dd>'+esc(user.name)+'</dd><dt>Email</dt><dd>'+esc(user.email)+'</dd></dl><p class="small">Your sign-in details are managed by your identity provider.</p></div><div class="panel"><h2>Privacy and account</h2><p><a href="/privacy.html">Privacy policy</a> · <a href="/terms.html">Terms</a></p><button class="btn ghost" type="button" data-signout>Sign out</button></div></div>'+
    '<div data-account-view="cards" hidden><div class="panel"><h2>Payment methods</h2>'+(mode==="test"?'<ul id="saved-cards" class="wefix-saved-cards" aria-label="Saved cards"></ul><p class="small" id="saved-cards-status" role="status"></p><button type="button" class="btn" id="manage-cards">Add card</button><form id="card-setup-form" hidden><h3>Add a card</h3><div id="card-payment-element"></div><p class="small">By saving this card, you agree to store it for future purchases you initiate on WeFix. No charge is made now.</p><div class="wefix-card-actions"><button type="submit" class="btn" id="save-card" disabled>Save card</button><button type="button" class="btn ghost" id="cancel-card">Cancel</button></div></form><form id="card-edit-form" hidden><h3>Update expiry date</h3><p class="small" id="card-edit-label"></p><div class="wefix-card-actions"><label>Month <input id="card-exp-month" type="number" min="1" max="12" required></label><label>Year <input id="card-exp-year" type="number" min="2000" max="9999" required></label></div><div class="wefix-card-actions"><button type="submit" class="btn">Save changes</button><button type="button" class="btn ghost" id="cancel-card-edit">Cancel</button></div></form><p id="cards-status" role="status" aria-live="polite"></p>':'<p>Saved payment methods are not available yet.</p>')+'</div></div></div></section>';
}
export function page(title,body,{privatePage=false,signedIn=false}={}) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+esc(title)+' | WeFix</title><link rel="icon" href="/assets/favicon.svg"><link rel="stylesheet" href="/css/styles.css"><link rel="stylesheet" href="/css/app.css">'+(signedIn?'<link rel="stylesheet" href="/css/account-nav.css"><script type="module" src="/js/account-ui.js"></script>':'')+(privatePage?'<meta name="robots" content="noindex,nofollow">':'')+'</head><body><a class="skip" href="#main">Skip to content</a>'+(signedIn?accountHeader("help"):header)+'<main class="wrap app-main" id="main">'+body+'</main>'+footer+'<script src="/js/auth.js" defer></script><script type="module" src="/js/help-ui.js"></script></body></html>';
}
export function helpNav(active="help",signedIn=false) {
  return '<nav class="help-nav" aria-label="Help Centre"><a href="/help"'+(active==="help"?' aria-current="page"':'')+'>Help Centre</a><a href="/help/conversations"'+(active==="tickets"?' aria-current="page"':'')+'>My Tickets</a>'+'</nav>';
}
export const supportForm=(action,securityFields,body)=>'<form method="post" class="stack" action="'+esc(action)+'">'+securityFields+body+'</form>';
export function newTicketForm(reference,securityFields,topics,suggestions){
  return supportForm(ticketPath(reference),securityFields,'<label for="subject">Subject</label><input id="subject" name="subject" required maxlength="120"><label for="topic">Topic</label><select id="topic" name="topic" required><option value="" selected disabled>Choose a topic</option>'+Object.entries(topics).map(([v,l])=>'<option value="'+v+'">'+esc(l)+'</option>').join("")+'</select>'+suggestions+'<label for="message">Message</label><textarea id="message" name="message" rows="7" required maxlength="4000"></textarea><button class="btn">Send ticket</button>');
}
export function signIn(error=false,billing=false,newTicket=false,reference="",upload=false) {
  return page(upload?"Sign in to upload a photo":billing?"Sign in to buy credits":newTicket?"Sign in to contact support":"Sign in to My Tickets",(upload?"":helpNav("tickets"))+'<section class="app-panel narrow"><p class="eyebrow">'+(upload?"WeFix":"WeFix Help Centre")+'</p><h1>Sign in</h1><p>'+(upload?"Continue securely with your Google account to upload a photo.":billing?"Continue securely with your Google account to buy credits.":newTicket?"Continue securely with your Google account to send your support ticket.":"Continue securely with your Google account to view and manage your support tickets.")+'</p>'+(error?'<p role="alert">Sign-in did not complete. Please try again.</p>':'')+'<button type="button" class="btn" data-google-signin '+(upload?'data-app-signin':billing?'data-billing-signin':newTicket?'data-new-ticket-signin'+(validSupportReference(reference)?' data-support-reference="'+esc(reference)+'"':''):'')+'>Continue with Google</button><p role="status" id="auth-status"></p><p>By continuing, you agree to the <a href="/terms.html">terms</a> and <a href="/privacy.html">privacy policy</a>.</p><p>Having trouble signing in? Email <a href="mailto:support@wefix.pics">support@wefix.pics</a>.</p></section>',{privatePage:true});
}
export function contactNote(){return '<aside class="app-panel"><h2>Need more help?</h2><p><a href="/help/conversations">Open My Tickets</a> or email <a href="mailto:support@wefix.pics">support@wefix.pics</a>.</p></aside>';}

export function publicHelpPage(title,body,signedIn=false){
  return page(title,helpNav("help",signedIn)+body+(signedIn?contactNote():""),{privatePage:signedIn,signedIn});
}
// The authenticated native UI can select photos locally while the processing
// bridge is unadmitted. No photo data or jobs leave the browser in this mode.
export function photoToolPreview(html,user={},mode="test"){
  return html.replace(/<header class="top">[\s\S]*?<\/header>/,accountHeader("fix",true))
    .replace('</head>','<link rel="stylesheet" href="/css/account-nav.css"></head>')
    .replace('id="v-fix" hidden','id="v-fix"')
    .replace('<form class="step" id="job" novalidate>','<form class="step" id="job" method="post" action="/app" novalidate>')
    .replace('<p class="msg" id="go-msg" role="status" aria-live="polite"></p>','<p class="msg" id="go-msg" role="status" aria-live="polite">Photo processing is not connected yet.</p>')
    .replace('<section class="results" aria-labelledby="h-jobs">','<section class="results" aria-labelledby="h-jobs" hidden>')
    .replace('</main>',()=>accountOverview(user,mode)+'</main>')
    .replace('<script src="/js/photo-tool.js" defer></script>','<script src="/js/auth.js" defer></script><script type="module" src="/js/photo-tool-preview.js"></script><script type="module" src="/js/account-ui.js"></script>');
}
