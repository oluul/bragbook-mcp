import { arch } from "node:os";
import { loadConfig } from "../auth/config.js";
import { readRecentErrors, logPath, redact } from "../diagnostics/log.js";
import { CLIENTS } from "../install/clients.js";
import { clientEnv, toolStates } from "../install/index.js";
import { API, githubGet } from "../source/github.js";
import { VERSION } from "../version.js";
import type { Deps } from "./io.js";
import { tokenGetter } from "./library.js";

export const ISSUES_URL = "https://github.com/oluul/bragbook-mcp/issues/new";

/** A report to paste into an issue. Contains no tokens and no library content. */
export async function doctor(deps: Deps): Promise<number> {
  const p = (s: string) => deps.io.print(s);
  p(`bragbook-mcp ${VERSION}`);
  p(`Node ${process.version} on ${deps.platform} ${arch()}`);
  const config = await loadConfig(deps.configPath).catch(() => null);
  p(`Config: ${deps.configPath} (${config ? "found" : "missing"})`);

  let token: string | null = null;
  try {
    const t = await tokenGetter(deps, config)();
    token = t.token;
    p(`Sign-in: ${t.source === "saved" ? `saved @${config?.auth?.login ?? "unknown"}` : t.source === "gh" ? "gh auth token" : "GITHUB_TOKEN"}`);
  } catch (e) {
    p(`Sign-in: none${config?.auth ? ` (${redact((e as Error).message)})` : ""}`);
  }
  const repo = config?.repo;
  p(`Repository: ${repo ? `${repo} (${config?.level === "full" ? "full" : "public"})` : "none"}`);
  if (repo && token) {
    try {
      const res = await githubGet(deps.fetch, token, `${API}/repos/${repo}`);
      p(`GitHub: reachable (rate limit ${res.headers.get("x-ratelimit-remaining") ?? "?"} left)`);
    } catch (e) {
      p(`GitHub: ${redact((e as Error).name)}: ${redact((e as Error).message)}`);
    }
  }

  p("AI tools:");
  for (const s of await toolStates(clientEnv(deps), deps.clients ?? CLIENTS)) {
    p(`  ${s.client.name}: ${!s.detected ? "not found" : s.installed ? "added" : "not added"}`);
  }

  const errors = await readRecentErrors(logPath(deps.configPath));
  if (errors.length === 0) p("Recent errors: none");
  else {
    p("Recent errors:");
    for (const e of errors) p(`  ${e.time} [${e.where}] ${e.name}: ${redact(String(e.message))}${e.status ? ` (${e.status})` : ""}`);
  }
  p("");
  p(`If you need help, open an issue and paste this report (it contains no tokens): ${ISSUES_URL}`);
  return 0;
}
