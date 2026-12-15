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
  if (u.origin !== origin || (isProduction && origin !== ORIGIN)) throw new Error("Invalid BETTER_AUTH_URL");
  if (isProduction && process.env.BETTER_AUTH_TRUSTED_ORIGINS !== ORIGIN) throw new Error("Invalid trusted origin");
  if (required("BETTER_AUTH_SECRET").length < 48) throw new Error("BETTER_AUTH_SECRET must be at least 48 characters");
  required("GOOGLE_CLIENT_ID"); required("GOOGLE_CLIENT_SECRET");
  if (!/^postgres(?:ql)?:\/\//.test(required("DATABASE_URL"))) throw new Error("PostgreSQL required");
}
