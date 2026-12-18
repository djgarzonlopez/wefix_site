export const ORIGIN = "https://wefix.pics";
export const BASE = "https://support.rogueterrapin.io";
export const PORTAL = "wefix";
export const ACCOUNT = 5;
export const INBOX = 9;
export const isProduction = process.env.NODE_ENV === "production";
export const origin = process.env.BETTER_AUTH_URL || "http://localhost:3000";
export function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error("Missing required setting: " + name);
  return value;
}
export function validateEnvironment() {
  const u = new URL(origin);
  const uat = process.env.MAI_LOGS_ENVIRONMENT === "staging" && process.env.RELEASE_TAG === "v0.0.0";
  const expected = uat ? "https://uat.wefix.pics" : ORIGIN;
  if (u.origin !== origin || (isProduction && origin !== expected)) throw new Error("Invalid BETTER_AUTH_URL");
  if (isProduction && process.env.BETTER_AUTH_TRUSTED_ORIGINS !== expected) throw new Error("Invalid trusted origin");
  if (required("BETTER_AUTH_SECRET").length < 48) throw new Error("BETTER_AUTH_SECRET must be at least 48 characters");
  required("GOOGLE_CLIENT_ID"); required("GOOGLE_CLIENT_SECRET");
  if (!/^postgres(?:ql)?:\/\//.test(required("DATABASE_URL"))) throw new Error("PostgreSQL required");
}

export const releaseTag=process.env.RELEASE_TAG||"v0.0.0";
export const releaseSha=process.env.RELEASE_SHA||"0".repeat(40);
export const releaseIdentity=Object.freeze({
  serviceName:"wefix-website",serviceVersion:releaseTag.slice(1),
  releaseTag,releaseSha
});
export function validateReleaseIdentity() {
  if(!/^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(releaseTag)||
     !/^[a-f0-9]{40}$/.test(releaseSha)||(isProduction&&/^0+$/.test(releaseSha)))
    throw new Error("Invalid production release identity");
}
