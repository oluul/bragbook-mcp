import { loadConfig, saveConfig, type Config } from "../auth/config.js";
import { resolveToken, type TokenSource } from "../auth/resolve.js";
import { Library } from "../core/library.js";
import type { Level } from "../core/privacy.js";
import { GitHubSource } from "../source/github.js";
import type { Deps } from "./io.js";

/** Token getter bound to a loaded config; refreshed sign-ins are saved back. */
export function tokenGetter(deps: Deps, config: Config | null): () => Promise<{ token: string; source: TokenSource }> {
  return () =>
    resolveToken({ config, env: deps.env, fetch: deps.fetch, exec: deps.exec, now: deps.now, clientId: deps.clientId,
      save: (c) => saveConfig(c, deps.configPath) });
}

export async function openLibrary(deps: Deps, repo: string, level: Level, config?: Config | null): Promise<Library> {
  const cfg = config === undefined ? await loadConfig(deps.configPath) : config;
  const get = tokenGetter(deps, cfg);
  return new Library(new GitHubSource({ repo, fetch: deps.fetch, token: async () => (await get()).token }), level);
}
