import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { loadConfig } from "../auth/config.js";
import { Library } from "../core/library.js";
import type { Level } from "../core/privacy.js";
import { createServer } from "../core/server.js";
import { AuthError, type Source } from "../source/types.js";
import type { Deps } from "./io.js";
import { openLibrary } from "./library.js";
import { logError, logPath } from "../diagnostics/log.js";

const notConfigured: Source = {
  list: async () => { throw new AuthError("No repository configured."); },
  read: async () => { throw new AuthError("No repository configured."); },
};

/** Run the MCP server on stdio. Never writes anything but protocol to stdout. */
export async function serve(deps: Deps, overrides: { repo?: string; level?: Level }): Promise<number> {
  const config = await loadConfig(deps.configPath).catch(() => null);
  const repo = overrides.repo ?? config?.repo;
  const level: Level = overrides.level ?? (config?.level === "full" ? "full" : "public");
  let library: Library;
  if (repo) {
    library = await openLibrary(deps, repo, level, config);
  } else {
    process.stderr.write("No repository configured. Run `npx bragbook-mcp setup`.\n");
    library = new Library(notConfigured, level);
  }
  const log = logPath(deps.configPath);
  const onError = (tool: string, e: unknown) => void logError(log, `tool:${tool}`, e);
  await createServer(library, { repo: repo ?? "(not configured)", onError }).connect(new StdioServerTransport());
  return 0;
}
