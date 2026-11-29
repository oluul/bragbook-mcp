import { execFile } from "node:child_process";
import { AuthError } from "../source/types.js";
import type { Config } from "./config.js";
import { CLIENT_ID, refreshAuth } from "./device.js";

export type TokenSource = "saved" | "GITHUB_TOKEN" | "gh";

const REFRESH_MARGIN_MS = 5 * 60_000;

export interface ResolveOptions {
  config: Config | null;
  env: Record<string, string | undefined>;
  fetch: typeof fetch;
  exec?: (cmd: string, args: string[]) => Promise<string>;
  save: (c: Config) => Promise<void>;
  now: () => number;
  clientId?: string;
}

export function execText(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { timeout: 3000, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
  });
}

/** Saved sign-in (refreshed when needed) → GITHUB_TOKEN → `gh auth token`. */
export async function resolveToken(o: ResolveOptions): Promise<{ token: string; source: TokenSource }> {
  const auth = o.config?.auth;
  if (auth?.token) {
    const expires = auth.expires_at ? Date.parse(auth.expires_at) : Infinity;
    if (expires - o.now() > REFRESH_MARGIN_MS) return { token: auth.token, source: "saved" };
    const fresh = await refreshAuth(o.fetch, o.clientId ?? CLIENT_ID, auth, o.now);
    o.config!.auth = fresh;
    await o.save(o.config!);
    return { token: fresh.token, source: "saved" };
  }
  const env = o.env.GITHUB_TOKEN?.trim();
  if (env) return { token: env, source: "GITHUB_TOKEN" };
  try {
    const gh = (await (o.exec ?? execText)("gh", ["auth", "token"])).trim();
    if (gh) return { token: gh, source: "gh" };
  } catch {
    // gh not installed or not signed in
  }
  throw new AuthError("No GitHub sign-in found.");
}
