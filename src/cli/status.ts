import { loadConfig } from "../auth/config.js";
import { API, githubGet } from "../source/github.js";
import { AuthError } from "../source/types.js";
import type { Deps } from "./io.js";
import { printToolStatus } from "../install/index.js";
import { tokenGetter } from "./library.js";

export async function status(deps: Deps, overrides: { repo?: string; level?: string }): Promise<number> {
  const code = await account(deps, overrides);
  await printToolStatus(deps);
  return code;
}

async function account(deps: Deps, overrides: { repo?: string; level?: string }): Promise<number> {
  const { io } = deps;
  const config = await loadConfig(deps.configPath);
  const repo = overrides.repo ?? config?.repo;
  try {
    const { token, source } = await tokenGetter(deps, config)();
    io.print(source === "saved" ? `Signed in: @${config?.auth?.login ?? "unknown"} (saved)` : `Signed in: using ${source === "gh" ? "gh auth token" : "GITHUB_TOKEN"}`);
    io.print(`Repository: ${repo ?? "(none)"}`);
    io.print(`Access level: ${overrides.level ?? (config?.level === "full" ? "full" : "public")}`);
    io.print(`Config: ${deps.configPath}`);
    if (!repo) {
      io.print("No repository configured. Run `npx bragbook-mcp setup`.");
      return 1;
    }
    await githubGet(deps.fetch, token, `${API}/repos/${repo}`);
    io.print("Repository is readable.");
    return 0;
  } catch (e) {
    io.print(`Config: ${deps.configPath}`);
    io.print(e instanceof AuthError ? "Not signed in. Run `npx bragbook-mcp setup`." : `Problem: ${(e as Error).message}`);
    return 1;
  }
}
