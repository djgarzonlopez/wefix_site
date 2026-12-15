// Deterministic local search of published guidance. No remote search, AI
// service, telemetry or access to support subject/message fields.
const stop=new Set("a an and are as at be been but by can could did do does for from had has have how i in is it its me my of on or our please s should t that the their them this to was were what when where which who why will with won would you your cant cannot wont dont doesnt didnt isnt arent havent hasnt wasnt werent couldnt wouldnt shouldnt im ive youre unable not".split(" "));
const aliases=new Map();
for(const group of [
  ["signin","login","logon"],
  ["colour","color","colours","colors","colourise","colourize","colorise","colorize","colourisation","colorization","colourization","colorisation"],
  ["upload","uploads","uploading","uploaded"],
  ["download","downloads","downloading","downloaded"],
  ["photo","photos","picture","pictures","image","images"],
  ["credit","credits"],
  ["refund","refunds","refunded","refunding","returned","returns"],
  ["cancel","cancels","canceled","cancelled","canceling","cancelling","cancellation"],
  ["restore","restores","restored","restoring","restoration"],
  ["upscale","upscales","upscaled","upscaling","enlarge","enlarged","enlarging","enlargement"],
  ["job","jobs"],
  ["fail","failed","failure","failures","failing","fails"],
  ["ticket","tickets"],
  ["delete","deleted","deleting","deletion"],
  ["account","accounts"],
  ["waitlist","waitlists"],
])for(const word of group)aliases.set(word,group[0]);
export function normalise(value){
  return String(value??"").normalize("NFD").replace(/\p{M}/gu,"").toLowerCase()
    .replace(/[’']/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim()
    .replace(/\b(?:sign|log|logging)\s+in\b/g,"signin")
    .replace(/\bwait\s+list\b/g,"waitlist")
    .split(" ").map(w=>aliases.get(w)||w).join(" ");
}
export function searchTerms(value){
  const words=normalise(String(value??"").slice(0,100)).split(" ").filter(Boolean);
  return [...new Set(words.filter(w=>!stop.has(w)))].slice(0,16);
}
export function indexRecord(record){
  return {...record,title:normalise(record.title),category:normalise(record.category),
    description:normalise(record.description),body:normalise(record.body)};
}
// The RT/mAIstudio weighting: title phrase > title tokens > category >
// description > body. Require all meaningful tokens, not exact word order.
// Match a short word only as a whole token to avoid e.g. "4" matching 640.
function contains(field,token){
  return token.length<=2?(" "+field+" ").includes(" "+token+" "):field.includes(token);
}
export function rankSearch(records,query){
  const tokens=searchTerms(query);
  if(!tokens.length)return [];
  const phrase=tokens.join(" ");
  const scored=[];
  for(const record of records){
    const {title,category,description,body}=record;
    const fields=[title,category,description,body];
    if(!tokens.every(token=>fields.some(f=>contains(f,token))))continue;
    let score=title===phrase?100:title.startsWith(phrase)?70:title.includes(phrase)?50:0;
    if(category.includes(phrase))score+=25;
    if(description.includes(phrase))score+=20;
    for(const token of tokens){
      if(contains(title,token))score+=12;
      if(contains(category,token))score+=7;
      if(contains(description,token))score+=5;
      if(contains(body,token))score+=1;
    }
    scored.push({record,score});
  }
  return scored.sort((a,b)=>b.score-a.score||a.record.position-b.record.position||
    a.record.title.localeCompare(b.record.title,"en")||a.record.slug.localeCompare(b.record.slug,"en")).map(s=>s.record);
}
