import { loadConfig, saveConfig, type Config } from "../auth/config.js";
import { resolveToken, type TokenSource } from "../auth/resolve.js";
import { Library } from "../core/library.js";
import type { Level } from "../core/privacy.js";
import { GitHubSource } from "../source/github.js";
import type { Deps } from "./io.js";

/** Token getter bound to a loaded config; refreshed sign-ins are saved back. */
export function tokenGetter(deps: Deps, config: Config | null): () => Promise<{ token: string; source: TokenSource }> {
  const reload = () => loadConfig(deps.configPath);
  // Refresh tokens are single-use: write back only `auth`, keeping whatever setup saved since.
  const save = async (c: Config) => saveConfig({ ...((await reload().catch(() => null)) ?? c), auth: c.auth }, deps.configPath);
  let inflight: Promise<{ token: string; source: TokenSource }> | null = null;
  // One resolution at a time, so concurrent tool calls never spend the refresh token twice.
  return () =>
    (inflight ??= resolveToken({ config, env: deps.env, fetch: deps.fetch, exec: deps.exec, now: deps.now, clientId: deps.clientId, save, reload })
      .finally(() => { inflight = null; }));
}

export async function openLibrary(deps: Deps, repo: string, level: Level, config?: Config | null): Promise<Library> {
  const cfg = config === undefined ? await loadConfig(deps.configPath) : config;
  const get = tokenGetter(deps, cfg);
  return new Library(new GitHubSource({ repo, fetch: deps.fetch, token: async () => (await get()).token }), level);
}
