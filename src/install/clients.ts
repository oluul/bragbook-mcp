import { join } from "node:path";
import type { Level } from "../core/privacy.js";
import { isDeepStrictEqual } from "node:util";
import { getJson, hasJson, readText, removeJson, upsertJson, type EditResult } from "./jsonFile.js";
import { desktopLaunch, entryName, serverArgs, type Launch } from "./launch.js";
import { hasTomlServer, isTomlServerCurrent, removeToml, renderTomlServer, upsertToml } from "./tomlFile.js";

export interface ClientEnv {
  home: string;
  platform: NodeJS.Platform;
  env: Record<string, string | undefined>;
  execPath: string;
  exists(p: string): boolean;
  run(cmd: string, args: string[]): Promise<string>;
}

export type ClientId = "claude-code" | "claude-desktop" | "codex" | "cursor" | "vscode" | "windsurf" | "kiro" | "gemini" | "copilot-cli";

export interface Outcome {
  ok: boolean;
  message: string;
  /** Ready-to-paste fallback when `ok` is false. */
  manual?: string;
}

export interface Client {
  id: ClientId;
  name: string;
  /** What to do after adding, e.g. "restart Cursor". */
  restart?: string;
  detect(e: ClientEnv): Promise<boolean>;
  has(e: ClientEnv, level?: Level): Promise<boolean>;
  /** Whether an existing entry matches what `add` would write now (absent = can't tell, treated as current). */
  isCurrent?(e: ClientEnv, level?: Level): Promise<boolean>;
  add(e: ClientEnv, level?: Level): Promise<Outcome>;
  remove(e: ClientEnv, level?: Level): Promise<Outcome>;
}

const succeeds = (p: Promise<unknown>) => p.then(() => true, () => false);
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e)).split("\n")[0];
const appData = (e: ClientEnv) => e.env.APPDATA ?? join(e.home, "AppData", "Roaming");

/** A per-OS app support directory: macOS Application Support, Windows %APPDATA%, Linux ~/.config. */
function appDir(e: ClientEnv, ...parts: string[]): string {
  if (e.platform === "darwin") return join(e.home, "Library", "Application Support", ...parts);
  if (e.platform === "win32") return join(appData(e), ...parts);
  return join(e.home, ".config", ...parts);
}

function launchFor(e: ClientEnv, level?: Level): Launch {
  return desktopLaunch(level, { execPath: e.execPath, platform: e.platform, exists: (p) => e.exists(p) });
}

function editOutcome(r: EditResult, manual: () => string, removing = false): Outcome {
  const backup = r.backup ? " (backup saved)" : "";
  switch (r.status) {
    case "added":
    case "updated":
      return { ok: true, message: `added to ${r.file}${backup}` };
    case "unchanged":
      return { ok: true, message: "already added" };
    case "removed":
      return { ok: true, message: `removed from ${r.file}${backup}` };
    case "absent":
      return { ok: true, message: removing ? "not added" : "already added" };
    case "unreadable":
      return removing
        ? { ok: false, message: `couldn't edit ${r.file} (it may contain comments); remove "bragbook" from it by hand` }
        : { ok: false, message: `couldn't read ${r.file} (it may contain comments); add this manually:`, manual: manual() };
  }
}

function jsonClient(o: {
  id: ClientId;
  name: string;
  restart?: string;
  dir: (e: ClientEnv) => string;
  file: (e: ClientEnv) => string;
  key: string;
  entry?: (l: Launch) => Record<string, unknown>;
}): Client {
  const entry = (e: ClientEnv, level?: Level) => (o.entry ?? ((l) => ({ ...l })))(launchFor(e, level));
  const snippet = (e: ClientEnv, level?: Level) => JSON.stringify({ [o.key]: { [entryName(level)]: entry(e, level) } }, null, 2);
  return {
    id: o.id,
    name: o.name,
    restart: o.restart,
    detect: async (e) => e.exists(o.dir(e)),
    has: (e, level) => hasJson(o.file(e), [o.key, entryName(level)]),
    isCurrent: async (e, level) => isDeepStrictEqual(await getJson(o.file(e), [o.key, entryName(level)]), entry(e, level)),
    add: async (e, level) => editOutcome(await upsertJson(o.file(e), [o.key, entryName(level)], entry(e, level)), () => snippet(e, level)),
    remove: async (e, level) => editOutcome(await removeJson(o.file(e), [o.key, entryName(level)]), () => snippet(e, level), true),
  };
}

const codexHome = (e: ClientEnv) => e.env.CODEX_HOME || join(e.home, ".codex");
const copilotHome = (e: ClientEnv) => e.env.COPILOT_HOME || join(e.home, ".copilot");

const claudeCode: Client = {
  id: "claude-code",
  name: "Claude Code",
  detect: (e) => succeeds(e.run("claude", ["--version"])),
  has: (e, level) => succeeds(e.run("claude", ["mcp", "get", entryName(level)])),
  async add(e, level) {
    const name = entryName(level);
    const args = ["mcp", "add", "-s", "user", name, "--", "npx", ...serverArgs(level)];
    await e.run("claude", ["mcp", "remove", "-s", "user", name]).catch(() => undefined);
    try {
      await e.run("claude", args);
      return { ok: true, message: "added (claude mcp add -s user)" };
    } catch (err) {
      return { ok: false, message: `claude mcp add failed: ${errText(err)}`, manual: ["claude", ...args].join(" ") };
    }
  },
  async remove(e, level) {
    try {
      await e.run("claude", ["mcp", "remove", "-s", "user", entryName(level)]);
      return { ok: true, message: "removed" };
    } catch {
      return { ok: true, message: "not added" };
    }
  },
};

const codex: Client = {
  id: "codex",
  name: "Codex (CLI, app, IDE)",
  restart: "restart the Codex app if it's open",
  detect: async (e) => e.exists(codexHome(e)) || (await succeeds(e.run("codex", ["--version"]))),
  has: async (e, level) => hasTomlServer((await readText(join(codexHome(e), "config.toml"))) ?? "", entryName(level)),
  isCurrent: async (e, level) =>
    isTomlServerCurrent((await readText(join(codexHome(e), "config.toml"))) ?? "", entryName(level), launchFor(e, level)),
  add: async (e, level) =>
    editOutcome(await upsertToml(join(codexHome(e), "config.toml"), entryName(level), launchFor(e, level)), () =>
      renderTomlServer(entryName(level), launchFor(e, level))),
  remove: async (e, level) =>
    editOutcome(await removeToml(join(codexHome(e), "config.toml"), entryName(level)), () => `remove the [mcp_servers.${entryName(level)}] table by hand`, true),
};

export const CLIENTS: Client[] = [
  claudeCode,
  jsonClient({
    id: "claude-desktop",
    name: "Claude Desktop",
    restart: "restart Claude Desktop",
    dir: (e) => appDir(e, "Claude"),
    file: (e) => join(appDir(e, "Claude"), "claude_desktop_config.json"),
    key: "mcpServers",
  }),
  codex,
  jsonClient({ id: "cursor", name: "Cursor", restart: "restart Cursor", dir: (e) => join(e.home, ".cursor"), file: (e) => join(e.home, ".cursor", "mcp.json"), key: "mcpServers" }),
  jsonClient({
    id: "vscode",
    name: "VS Code",
    restart: "reload VS Code",
    dir: (e) => appDir(e, "Code", "User"),
    file: (e) => join(appDir(e, "Code", "User"), "mcp.json"),
    key: "servers",
    entry: (l) => ({ type: "stdio", ...l }),
  }),
  jsonClient({
    id: "windsurf",
    name: "Windsurf",
    restart: "restart Windsurf",
    dir: (e) => join(e.home, ".codeium", "windsurf"),
    file: (e) => join(e.home, ".codeium", "windsurf", "mcp_config.json"),
    key: "mcpServers",
  }),
  jsonClient({ id: "kiro", name: "Kiro", restart: "restart Kiro", dir: (e) => join(e.home, ".kiro"), file: (e) => join(e.home, ".kiro", "settings", "mcp.json"), key: "mcpServers" }),
  jsonClient({ id: "gemini", name: "Gemini CLI", dir: (e) => join(e.home, ".gemini"), file: (e) => join(e.home, ".gemini", "settings.json"), key: "mcpServers" }),
  jsonClient({
    id: "copilot-cli",
    name: "GitHub Copilot CLI",
    dir: copilotHome,
    file: (e) => join(copilotHome(e), "mcp-config.json"),
    key: "mcpServers",
    entry: (l) => ({ type: "local", ...l, tools: ["*"] }),
  }),
];

export const CLIENT_IDS = CLIENTS.map((c) => c.id);
