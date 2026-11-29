import { AuthError } from "../source/types.js";
import type { SavedAuth } from "./config.js";

/** Public client ID of the bragbook-mcp GitHub App. Device flow needs no client secret. */
export const CLIENT_ID = process.env.BRAGBOOK_GITHUB_CLIENT_ID ?? "Iv23lir5aXSCRkLZQdue";
export const APP_SLUG = "bragbook-mcp";

const DEVICE_CODE_URL = "https://github.com/login/device/code";
const TOKEN_URL = "https://github.com/login/oauth/access_token";

type Fetch = typeof fetch;

export interface DeviceCode {
  device_code: string;
  user_code: string;
  verification_uri: string;
  interval: number;
  expires_in: number;
}

interface TokenResponse {
  access_token?: string;
  expires_in?: number;
  refresh_token?: string;
  refresh_token_expires_in?: number;
  error?: string;
  error_description?: string;
  interval?: number;
}

async function post<T>(fetchFn: Fetch, url: string, body: Record<string, string>): Promise<T> {
  const res = await fetchFn(url, {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`GitHub sign-in failed (${res.status}).`);
  return (await res.json()) as T;
}

function toAuth(t: TokenResponse, now: number): SavedAuth {
  const auth: SavedAuth = { token: t.access_token! };
  if (t.expires_in) auth.expires_at = new Date(now + t.expires_in * 1000).toISOString();
  if (t.refresh_token) auth.refresh_token = t.refresh_token;
  if (t.refresh_token_expires_in) auth.refresh_expires_at = new Date(now + t.refresh_token_expires_in * 1000).toISOString();
  return auth;
}

export async function requestDeviceCode(fetchFn: Fetch, clientId: string): Promise<DeviceCode> {
  return post<DeviceCode>(fetchFn, DEVICE_CODE_URL, { client_id: clientId });
}

/** Poll until the user approves in the browser. */
export async function pollForToken(
  fetchFn: Fetch,
  clientId: string,
  code: DeviceCode,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  now: () => number = Date.now,
): Promise<SavedAuth> {
  let interval = code.interval || 5;
  const deadline = now() + (code.expires_in || 900) * 1000;
  for (;;) {
    await sleep(interval * 1000);
    const t = await post<TokenResponse>(fetchFn, TOKEN_URL, {
      client_id: clientId,
      device_code: code.device_code,
      grant_type: "urn:ietf:params:oauth:grant-type:device_code",
    });
    if (t.access_token) return toAuth(t, now());
    switch (t.error) {
      case "authorization_pending":
        break;
      case "slow_down":
        interval = t.interval ?? interval + 5;
        break;
      case "access_denied":
        throw new Error("Sign-in was denied in the browser.");
      case "expired_token":
        throw new Error("The sign-in code expired. Run setup again.");
      default:
        throw new Error(`GitHub sign-in failed: ${t.error_description ?? t.error ?? "unknown error"}`);
    }
    if (now() > deadline) throw new Error("The sign-in code expired. Run setup again.");
  }
}

/** Exchange a refresh token for a new user token (device-flow tokens need no client secret). */
export async function refreshAuth(fetchFn: Fetch, clientId: string, auth: SavedAuth, now: () => number = Date.now): Promise<SavedAuth> {
  if (!auth.refresh_token) throw new AuthError("Sign-in expired.");
  let t: TokenResponse;
  try {
    t = await post<TokenResponse>(fetchFn, TOKEN_URL, { client_id: clientId, grant_type: "refresh_token", refresh_token: auth.refresh_token });
  } catch (e) {
    throw new AuthError((e as Error).message);
  }
  if (!t.access_token) throw new AuthError(t.error_description ?? t.error ?? "Could not refresh sign-in.");
  return { ...toAuth(t, now()), ...(auth.login ? { login: auth.login } : {}) };
}
