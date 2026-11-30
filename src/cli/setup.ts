import { loadConfig, saveConfig, type Config, type SavedAuth } from "../auth/config.js";
import { addToTools } from "../install/index.js";
import { logError, logPath } from "../diagnostics/log.js";
import { APP_SLUG, pollForToken, requestDeviceCode } from "../auth/device.js";
import { isBragbookRepo, listReadableRepos } from "../auth/repos.js";
import type { Level } from "../core/privacy.js";
import { API, githubGet } from "../source/github.js";
import type { Deps } from "./io.js";
import { openLibrary, tokenGetter } from "./library.js";

const INSTALL_URL = `https://github.com/apps/${APP_SLUG}/installations/new`;
const MAX_CHECKED = 30;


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

async function signIn(deps: Deps): Promise<SavedAuth> {
  const { io } = deps;
  const code = await requestDeviceCode(deps.fetch, deps.clientId);
  io.print(`Open ${code.verification_uri} and enter the code: ${code.user_code}`);
  await io.openUrl(code.verification_uri);
  io.print("Waiting for you to approve in the browser…");
  const auth = await pollForToken(deps.fetch, deps.clientId, code, deps.sleep, deps.now);
  const user = (await (await githubGet(deps.fetch, auth.token, `${API}/user`)).json()) as { login: string };
  auth.login = user.login;
  io.print(`Signed in as @${user.login}.`);
  return auth;
}

/** Reuse a saved sign-in that still works, if the user wants to. */
async function keepSavedSignIn(deps: Deps): Promise<SavedAuth | null> {
  const config = await loadConfig(deps.configPath).catch(() => null);
  if (!config?.auth?.token) return null;
  try {
    const { token, source } = await tokenGetter(deps, config)();
    if (source !== "saved") return null;
    const user = (await (await githubGet(deps.fetch, token, `${API}/user`)).json()) as { login: string };
    const a = (await deps.io.ask(`Signed in as @${user.login}. Keep this sign-in? [Y/n] `)).trim().toLowerCase();
    if (!["", "y", "yes"].includes(a)) return null;
    return { ...config.auth!, login: user.login };
  } catch {
    return null; // expired or revoked: sign in again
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
    const auth = (await keepSavedSignIn(deps)) ?? (await signIn(deps));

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
    io.print(`Config saved to ${deps.configPath}.`);
    io.print("");
    await addToTools(deps);
    io.print("");
    io.print("Done. Ask your AI assistant something like: \"Show my career timeline from bragbook.\"");
    io.print("Started using another AI tool later? Run `npx bragbook-mcp install`.");
    return 0;
  } catch (e) {
    await logError(logPath(deps.configPath), "setup", e);
    io.print(`Setup failed: ${e instanceof Error ? e.message : String(e)}`);
    io.print("Run `npx bragbook-mcp doctor` for a report you can share if you need help.");
    return 1;
  }
}
