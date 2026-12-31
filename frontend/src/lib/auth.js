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
let cachedExpiresAt = 0;
let inflightTokenPromise = null;
const DEFAULT_TOKEN_CACHE_MS = 60 * 1000;
const MAX_TOKEN_CACHE_MS = 5 * 60 * 1000;
const EXPIRY_SAFETY_BUFFER_MS = 30 * 1000;

function readTokenExpiresAt(token, now) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return now + DEFAULT_TOKEN_CACHE_MS;
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    if (typeof payload?.exp === "number" && Number.isFinite(payload.exp)) {
      const expMs = payload.exp * 1000 - EXPIRY_SAFETY_BUFFER_MS;
      return Math.min(expMs, now + MAX_TOKEN_CACHE_MS);
    }
  } catch {
    // Fall back to conservative default TTL if token payload cannot be decoded.
  }
  return now + DEFAULT_TOKEN_CACHE_MS;
}

export function clearCachedToken() {
  cachedToken = null;
  cachedExpiresAt = 0;
  inflightTokenPromise = null;
}

export async function getAccessToken({ forceRefresh = false } = {}) {
  const now = Date.now();
  if (!forceRefresh && cachedToken && now < cachedExpiresAt) {
    return cachedToken;
  }

  // Deduplicate concurrent token fetches (e.g. parallel /repos + /me or /documents + /chat).
  if (!forceRefresh && inflightTokenPromise) {
    return inflightTokenPromise;
  }

  const fetchPromise = (async () => {
    try {
      const result = await authClient.token();
      const token = result?.data?.token || null;
      if (token) {
        const resolvedAt = Date.now();
        cachedToken = token;
        cachedExpiresAt = readTokenExpiresAt(token, resolvedAt);
        return token;
      }
      return null;
    } catch {
      return null;
    } finally {
      if (inflightTokenPromise === fetchPromise) {
        inflightTokenPromise = null;
      }
    }
  })();

  inflightTokenPromise = fetchPromise;
  return fetchPromise;
}
