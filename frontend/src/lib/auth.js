import { createAuthClient } from "@neon/auth";
import { BetterAuthReactAdapter } from "@neon/auth/react/adapters";

const NEON_AUTH_URL = (import.meta.env.VITE_NEON_AUTH_URL || "").trim().replace(/\/+$/, "");

if (!NEON_AUTH_URL) {
  // Surface a clear setup hint in console rather than silently calling an empty host.
  console.error("VITE_NEON_AUTH_URL is missing. Add it to frontend/.env.local or Vercel env vars.");
}

export const authClient = createAuthClient(NEON_AUTH_URL || "https://unconfigured.local", {
  adapter: BetterAuthReactAdapter(),
});

let cachedToken = null;
let cachedAt = 0;
const TOKEN_CACHE_MS = 60 * 1000;

export function clearCachedToken() {
  cachedToken = null;
  cachedAt = 0;
}

export async function getAccessToken({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedToken && now - cachedAt < TOKEN_CACHE_MS) {
    return cachedToken;
  }

  try {
    const result = await authClient.token();
    const token = result?.data?.token || null;
    if (token) {
      cachedToken = token;
      cachedAt = now;
      return token;
    }
    return null;
  } catch {
    return null;
  }
}
