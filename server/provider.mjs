export class Unavailable extends Error {}
export class NotFound extends Error {}
export class ProviderError extends Unavailable {
  constructor(status) { super("Provider unavailable"); this.status = status; }
}
export const validId = n => Number.isSafeInteger(n) && n > 0 && n <= 2147483647;
export const slugOK = s => typeof s === "string" && /^[a-z0-9][a-z0-9-]{0,159}$/.test(s);
export const text = (v, max) => typeof v === "string" ? v.slice(0,max) : "";
export function items(v, maximum) {
  const rows = Array.isArray(v) ? v : v?.payload;
  if (!Array.isArray(rows) || rows.length > maximum || rows.some(r => !r || typeof r !== "object" || Array.isArray(r))) throw new Unavailable();
  return rows;
}
export async function jsonRequest(url, init={}, fetchImpl=fetch) {
  try {
    const response = await fetchImpl(url,{...init,redirect:"error",cache:"no-store",signal:AbortSignal.timeout(5000)});
    if (!response.ok) throw new ProviderError(response.status);
    if (!response.body) return null;
    const reader = response.body.getReader();
    const chunks=[]; let size=0;
    try {
      while (true) {
        const {value,done}=await reader.read(); if(done) break;
        size+=value.byteLength; if(size>2*1024*1024) throw new Unavailable();
        chunks.push(Buffer.from(value));
      }
    } finally { await reader.cancel().catch(()=>{}); }
    return size ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : null;
  } catch(e) { if(e instanceof Unavailable) throw e; throw new Unavailable(); }
}
