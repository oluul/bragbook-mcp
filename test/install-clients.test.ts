import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";
import { CLIENTS, type ClientId } from "../src/install/clients.js";
import { hasTomlServer } from "../src/install/tomlFile.js";
import { clientEnv, fakeRun, mkdirp, tempHome } from "./helpers/clientEnv.js";

const byId = (id: ClientId) => CLIENTS.find((c) => c.id === id)!;
const DESKTOP = { command: "/opt/node/bin/npx", args: ["-y", "bragbook-mcp"], env: { PATH: "/opt/node/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin" } };

test("nine tools in a fixed order", () => {
  expect(CLIENTS.map((c) => c.id)).toEqual(["claude-code", "claude-desktop", "codex", "cursor", "vscode", "windsurf", "kiro", "gemini", "copilot-cli"]);
  expect(byId("codex").name).toBe("Codex (CLI, app, IDE)");
});

test("detects exactly the tools present", async () => {
  const home = tempHome();
  mkdirp(home, ".cursor");
  mkdirp(home, ".codex");
  mkdirp(home, "Library/Application Support/Claude");
  const e = clientEnv({ home, run: fakeRun({ "claude --version": "2.0.0" }) });
  const found: string[] = [];
  for (const c of CLIENTS) if (await c.detect(e)) found.push(c.id);
  expect(found).toEqual(["claude-code", "claude-desktop", "codex", "cursor"]);
});

test("codex is detected by its command alone, or by CODEX_HOME", async () => {
  const home = tempHome();
  expect(await byId("codex").detect(clientEnv({ home, run: fakeRun({ "codex --version": "1" }) }))).toBe(true);
  mkdirp(home, "ch");
  expect(await byId("codex").detect(clientEnv({ home, env: { CODEX_HOME: join(home, "ch") } }))).toBe(true);
  expect(await byId("codex").detect(clientEnv({ home }))).toBe(false);
});

test("claude code: remove then add, with --level public for the public entry", async () => {
  const run = fakeRun({ "claude --version": "2", "claude mcp remove": new Error("not found"), "claude mcp add": "ok" });
  const o = await byId("claude-code").add(clientEnv({ home: tempHome(), run }), "public");
  expect(o).toEqual({ ok: true, message: "added (claude mcp add -s user)" });
  expect(run.calls).toEqual([
    ["claude", ["mcp", "remove", "-s", "user", "bragbook-public"]],
    ["claude", ["mcp", "add", "-s", "user", "bragbook-public", "--", "npx", "-y", "bragbook-mcp", "--level", "public"]],
  ]);
});

test("claude code: has() and remove()", async () => {
  const e = clientEnv({ home: tempHome(), run: fakeRun({ "claude mcp get bragbook": "bragbook: npx", "claude mcp remove": "ok" }) });
  expect(await byId("claude-code").has(e)).toBe(true);
  expect(await byId("claude-code").has(e, "public")).toBe(false);
  expect((await byId("claude-code").remove(e)).ok).toBe(true);
});

test("claude code failure is reported with a manual command", async () => {
  const o = await byId("claude-code").add(clientEnv({ home: tempHome(), run: fakeRun({ "claude mcp remove": "", "claude mcp add": new Error("boom") }) }));
  expect(o.ok).toBe(false);
  expect(o.message).toContain("boom");
  expect(o.manual).toBe("claude mcp add -s user bragbook -- npx -y bragbook-mcp");
});

test.each([
  ["claude-desktop", "Library/Application Support/Claude/claude_desktop_config.json", "mcpServers"],
  ["cursor", ".cursor/mcp.json", "mcpServers"],
  ["windsurf", ".codeium/windsurf/mcp_config.json", "mcpServers"],
  ["kiro", ".kiro/settings/mcp.json", "mcpServers"],
  ["gemini", ".gemini/settings.json", "mcpServers"],
] as const)("%s writes its file", async (id, rel, key) => {
  const home = tempHome();
  const e = clientEnv({ home });
  const o = await byId(id).add(e);
  expect(o.ok).toBe(true);
  expect(o.message).toBe(`added to ${join(home, rel)}`);
  expect(JSON.parse(await readFile(join(home, rel), "utf8"))).toEqual({ [key]: { bragbook: DESKTOP } });
  expect(await byId(id).has(e)).toBe(true);
  expect((await byId(id).add(e)).message).toBe("already added");
  expect((await byId(id).remove(e)).ok).toBe(true);
  expect(await byId(id).has(e)).toBe(false);
});

test("vscode uses servers + type stdio; copilot cli uses type local + tools", async () => {
  const home = tempHome();
  const e = clientEnv({ home });
  await byId("vscode").add(e);
  expect(JSON.parse(await readFile(join(home, "Library/Application Support/Code/User/mcp.json"), "utf8")))
    .toEqual({ servers: { bragbook: { type: "stdio", ...DESKTOP } } });
  await byId("copilot-cli").add(e, "public");
  expect(JSON.parse(await readFile(join(home, ".copilot/mcp-config.json"), "utf8"))).toEqual({
    mcpServers: { "bragbook-public": { type: "local", ...DESKTOP, args: ["-y", "bragbook-mcp", "--level", "public"], tools: ["*"] } } });
});

test("codex writes config.toml under CODEX_HOME", async () => {
  const home = tempHome();
  const e = clientEnv({ home, env: { CODEX_HOME: join(home, "ch") } });
  expect((await byId("codex").add(e)).ok).toBe(true);
  expect(hasTomlServer(await readFile(join(home, "ch", "config.toml"), "utf8"), "bragbook")).toBe(true);
  expect(await byId("codex").has(e)).toBe(true);
});

test("windows paths use APPDATA; linux claude desktop uses ~/.config/Claude", async () => {
  const home = tempHome();
  const e = clientEnv({ home, platform: "win32", env: { APPDATA: join(home, "Roaming") }, execPath: "C:\\node\\node.exe", exists: () => false });
  await byId("claude-desktop").add(e);
  expect(await readFile(join(home, "Roaming", "Claude", "claude_desktop_config.json"), "utf8")).toContain('"command": "npx"');
  await byId("vscode").add(e);
  expect(await readFile(join(home, "Roaming", "Code", "User", "mcp.json"), "utf8")).toContain('"servers"');
  const l = clientEnv({ home, platform: "linux" });
  mkdirp(home, ".config/Claude");
  expect(await byId("claude-desktop").detect(l)).toBe(true);
});

test("unreadable file → not ok, with a manual snippet", async () => {
  const home = tempHome();
  mkdirp(home, ".cursor");
  const { writeFile } = await import("node:fs/promises");
  await writeFile(join(home, ".cursor/mcp.json"), "{ // comment\n}");
  const o = await byId("cursor").add(clientEnv({ home }));
  expect(o.ok).toBe(false);
  expect(o.message).toBe(`couldn't read ${join(home, ".cursor/mcp.json")} (it may contain comments); add this manually:`);
  expect(JSON.parse(o.manual!)).toEqual({ mcpServers: { bragbook: DESKTOP } });
});
