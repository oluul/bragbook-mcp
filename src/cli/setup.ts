import { saveConfig, type Config } from "../auth/config.js";
import { APP_SLUG, pollForToken, requestDeviceCode } from "../auth/device.js";
import { isBragbookRepo, listReadableRepos } from "../auth/repos.js";
import type { Level } from "../core/privacy.js";
import { API, githubGet } from "../source/github.js";
import type { Deps } from "./io.js";
import { openLibrary } from "./library.js";

const INSTALL_URL = `https://github.com/apps/${APP_SLUG}/installations/new`;
const MAX_CHECKED = 30;

export const MCP_JSON = { mcpServers: { bragbook: { command: "npx", args: ["-y", "bragbook-mcp"] } } };

async function chooseRepo(deps: Deps, token: string): Promise<string | null> {
  const { io } = deps;
  let repos = await listReadableRepos(deps.fetch, token);
  while (repos.length === 0) {
    io.print(`bragbook-mcp can't read any repository yet. Install the app on your library repository (choose "Only select repositories"):`);
    io.print(`  ${INSTALL_URL}`);
    await io.openUrl(INSTALL_URL);
    if ((await io.ask("Press Enter when done (or type q to quit) ")).trim().toLowerCase() === "q") return null;
    repos = await listReadableRepos(deps.fetch, token);
  }
  const marked = new Set<string>();
  for (const r of repos.slice(0, MAX_CHECKED)) if (await isBragbookRepo(deps.fetch, token, r)) marked.add(r);
  const ordered = [...repos.filter((r) => marked.has(r)), ...repos.filter((r) => !marked.has(r))];
  const label = (r: string) => (marked.has(r) ? `${r} (bragbook)` : r);
  if (ordered.length === 1) {
    const a = (await io.ask(`Use ${label(ordered[0])}? [Y/n] `)).trim().toLowerCase();
    return a === "" || a === "y" || a === "yes" ? ordered[0] : null;
  }
  io.print("Repositories bragbook-mcp can read:");
  ordered.forEach((r, i) => io.print(`  ${i + 1}) ${label(r)}`));
  for (;;) {
    const n = Number((await io.ask("Repository number: ")).trim());
    if (Number.isInteger(n) && n >= 1 && n <= ordered.length) return ordered[n - 1];
  }
}

async function chooseLevel(deps: Deps): Promise<Level> {
  for (;;) {
    const a = (
      await deps.io.ask(
        "Access level — 1) full: everything in data/, for your own assistants  2) public: only content marked public-ok. Choose 1 or 2: ",
      )
    ).trim();
    if (a === "1") return "full";
    if (a === "2") return "public";
  }
}

/** Interactive: sign in with GitHub, pick the repository and level, save, print client config. */
export async function setup(deps: Deps): Promise<number> {
  const { io } = deps;
  if (!io.isTTY) {
    io.print("setup needs an interactive terminal. Run `npx bragbook-mcp setup` in a terminal window.");
    return 1;
  }
  try {
    const code = await requestDeviceCode(deps.fetch, deps.clientId);
    io.print(`Open ${code.verification_uri} and enter the code: ${code.user_code}`);
    await io.openUrl(code.verification_uri);
    io.print("Waiting for you to approve in the browser…");
    const auth = await pollForToken(deps.fetch, deps.clientId, code, deps.sleep, deps.now);
    const user = (await (await githubGet(deps.fetch, auth.token, `${API}/user`)).json()) as { login: string };
    auth.login = user.login;
    io.print(`Signed in as @${user.login}.`);

    const repo = await chooseRepo(deps, auth.token);
    if (!repo) {
      io.print("Setup cancelled. Nothing was saved.");
      return 1;
    }
    const level = await chooseLevel(deps);
    const config: Config = { version: 1, repo, level, auth };
    await saveConfig(config, deps.configPath);

    const docs = await (await openLibrary(deps, repo, level, config)).docs();
    io.print(`Read ${docs.length} document${docs.length === 1 ? "" : "s"} from ${repo}.`);
    io.print("");
    io.print("Add it to Claude Code:");
    io.print("  claude mcp add bragbook -- npx -y bragbook-mcp");
    io.print("");
    io.print("Or add this to your MCP client config (Claude Desktop, Cursor, …):");
    io.print(JSON.stringify(MCP_JSON, null, 2));
    io.print("");
    io.print(`Config saved to ${deps.configPath}.`);
    return 0;
  } catch (e) {
    io.print(`Setup failed: ${e instanceof Error ? e.message : String(e)}`);
    return 1;
  }
}
