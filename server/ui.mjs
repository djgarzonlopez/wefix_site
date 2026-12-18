import {validSupportReference} from "./support-reference.mjs";
export const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// Match the existing marketing website chrome; regression tests compare links
// and branding with index.html. Relative landing anchors become root anchors.
const header="<header class=\"site-header\">\n    <div class=\"wrap\">\n      <a class=\"brand\" href=\"/\" aria-label=\"WeFix home\"><img src=\"/assets/wordmark.svg\" width=\"106\" height=\"40\" alt=\"WeFix\"></a>\n      <nav class=\"nav\" aria-label=\"Main\">\n        <a href=\"/#what\">What it does</a>\n        <a href=\"/#examples\">Examples</a>\n        <a href=\"/#how\">How it works</a>\n        <a href=\"/#pricing\">Pricing</a>\n        <a href=\"/#waitlist\">Early bird</a>\n        <a href=\"/#faq\">Questions</a>\n        <a class=\"help-entry\" href=\"/help\" aria-current=\"page\">Help Centre</a>\n        <a class=\"btn\" href=\"/app\">Upload a photo</a>\n      </nav>\n    </div>\n  </header>";
const footer="<footer class=\"site-footer\">\n    <div class=\"wrap\">\n      <p class=\"legal\">© WeFix. Company details to be added before launch.</p>\n      <nav aria-label=\"Footer\">\n        <a href=\"/#what\">What it does</a>\n        <a href=\"/#pricing\">Pricing</a>\n        <a href=\"/#faq\">Questions</a>\n        <a href=\"/help\">Help Centre</a>\n        <a href=\"/privacy.html\">Privacy</a>\n        <a href=\"/terms.html\">Terms</a>\n      </nav>\n    </div>\n  </footer>";
export function page(title,body,{privatePage=false}={}) {
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+esc(title)+' | WeFix</title><link rel="icon" href="/assets/favicon.svg"><link rel="stylesheet" href="/css/styles.css"><link rel="stylesheet" href="/css/app.css">'+(privatePage?'<meta name="robots" content="noindex,nofollow">':'')+'</head><body><a class="skip" href="#main">Skip to content</a>'+header+'<main class="wrap app-main" id="main">'+body+'</main>'+footer+'<script src="/js/auth.js" defer></script><script type="module" src="/js/help-ui.js"></script></body></html>';
}
export function helpNav(active="help",signedIn=false) {
  return '<nav class="help-nav" aria-label="Help Centre"><a href="/help"'+(active==="help"?' aria-current="page"':'')+'>Help Centre</a><a href="/help/conversations"'+(active==="tickets"?' aria-current="page"':'')+'>My Tickets</a>'+(signedIn?'<button type="button" class="link-button" data-signout>Sign out</button>':'')+'</nav>';
}
export function signIn(error=false,billing=false,newTicket=false,reference="",upload=false) {
  return page(upload?"Sign in to upload a photo":billing?"Sign in to buy credits":newTicket?"Sign in to contact support":"Sign in to My Tickets",(upload?"":helpNav("tickets"))+'<section class="app-panel narrow"><p class="eyebrow">'+(upload?"WeFix":"WeFix Help Centre")+'</p><h1>Sign in</h1><p>'+(upload?"Continue securely with your Google account to upload a photo.":billing?"Continue securely with your Google account to buy credits.":newTicket?"Continue securely with your Google account to send your support ticket.":"Continue securely with your Google account to view and manage your support tickets.")+'</p>'+(error?'<p role="alert">Sign-in did not complete. Please try again.</p>':'')+'<button type="button" class="btn" data-google-signin '+(upload?'data-app-signin':billing?'data-billing-signin':newTicket?'data-new-ticket-signin'+(validSupportReference(reference)?' data-support-reference="'+esc(reference)+'"':''):'')+'>Continue with Google</button><p role="status" id="auth-status"></p><p>By continuing, you agree to the <a href="/terms.html">terms</a> and <a href="/privacy.html">privacy policy</a>.</p><p>Having trouble signing in? Email <a href="mailto:support@wefix.pics">support@wefix.pics</a>.</p></section>',{privatePage:true});
}
export function contactNote(){return '<aside class="app-panel"><h2>Need more help?</h2><p><a href="/help/conversations">Open My Tickets</a> or email <a href="mailto:support@wefix.pics">support@wefix.pics</a>.</p></aside>';}

export function publicHelpPage(title,body,signedIn=false){
  return page(title,helpNav("help",signedIn)+body+(signedIn?contactNote():""),{privatePage:signedIn});
}
// The authenticated native UI can select photos locally while the processing
// bridge is unadmitted. No photo data or jobs leave the browser in this mode.
export function photoToolPreview(html){
  return html.replace('class="wrap top-row"','class="wrap top-row app-header-row"')
    .replace('href="#/fix" aria-label="WeFix home"','href="/app" aria-label="WeFix home"')
    .replace('<a class="credits" id="who" href="#/account" hidden><b id="credits">0</b> credits</a>',
      '<nav class="tabs app-tabs" aria-label="Account"><a href="#/fix">Fix a photo</a><a href="#/account">Account</a><a href="/help">Help Centre</a></nav><div class="app-header-actions"><a class="btn" href="/billing/checkout">Buy credits</a><button type="button" class="btn ghost" data-signout>Sign out</button></div>')
    .replace('id="v-fix" hidden','id="v-fix"')
    .replace('<form class="step" id="job" novalidate>','<form class="step" id="job" method="post" action="/app" novalidate>')
    .replace('<p class="msg" id="go-msg" role="status" aria-live="polite"></p>','<p class="msg" id="go-msg" role="status" aria-live="polite">Photo processing is not connected yet.</p>')
    .replace('<section class="results" aria-labelledby="h-jobs">','<section class="results" aria-labelledby="h-jobs" hidden>')
    .replace('</main>','<section class="view" id="preview-account" hidden aria-labelledby="preview-account-title"><div class="wrap narrow"><h1 id="preview-account-title">Account</h1><div class="panel"><h2>Credits</h2><p><a class="btn" href="/billing/checkout">Buy credits</a> <a href="/billing/history">Purchase history</a></p><p class="small">Processing balance is not available yet.</p></div><p><a href="#/fix">Back to Fix a photo</a></p></div></section></main>')
    .replace('<script src="/js/photo-tool.js" defer></script>','<script src="/js/auth.js" defer></script><script type="module" src="/js/photo-tool-preview.js"></script>');
}
