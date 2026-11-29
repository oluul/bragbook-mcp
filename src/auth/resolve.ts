import { execFile } from "node:child_process";
import { AuthError } from "../source/types.js";
import type { Config, SavedAuth } from "./config.js";
import { CLIENT_ID, refreshAuth } from "./device.js";

export type TokenSource = "saved" | "GITHUB_TOKEN" | "gh";

const REFRESH_MARGIN_MS = 5 * 60_000;

export interface ResolveOptions {
  config: Config | null;
  env: Record<string, string | undefined>;
  fetch: typeof fetch;
  exec?: (cmd: string, args: string[]) => Promise<string>;
  save: (c: Config) => Promise<void>;
  /** Re-read the config file, to pick up a token another process has already refreshed. */
  reload?: () => Promise<Config | null>;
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
    const usable = (a?: SavedAuth) => !!a?.token && (a.expires_at ? Date.parse(a.expires_at) : Infinity) - o.now() > REFRESH_MARGIN_MS;
    if (usable(auth)) return { token: auth.token, source: "saved" };
    const adoptFromDisk = async () => {
      const disk = (await o.reload?.().catch(() => null))?.auth;
      if (disk && disk.token !== auth.token && usable(disk)) {
        o.config!.auth = disk;
        return disk.token;
      }
      return null;
    };
    const other = await adoptFromDisk();
    if (other) return { token: other, source: "saved" };
    let fresh: SavedAuth;
    try {
      fresh = await refreshAuth(o.fetch, o.clientId ?? CLIENT_ID, auth, o.now);
    } catch (e) {
      const raced = await adoptFromDisk(); // another process may have used the refresh token first
      if (raced) return { token: raced, source: "saved" };
      throw e;
    }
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
