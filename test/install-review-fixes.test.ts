import { mkdtemp, readFile, readlink, symlink, writeFile, lstat, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { CLIENTS } from "../src/install/clients.js";
import { upsertJson } from "../src/install/jsonFile.js";
import { desktopLaunch } from "../src/install/launch.js";
import { removeTomlServer, setTomlServer, upsertToml } from "../src/install/tomlFile.js";
import { saveConfig } from "../src/auth/config.js";
import { main, type Deps } from "../src/cli/main.js";
import { fakeIo } from "./helpers/fakeIo.js";
import { fakeFetch } from "./helpers/fakeFetch.js";
import { clientEnv, mkdirp, tempHome } from "./helpers/clientEnv.js";
import type { Client } from "../src/install/clients.js";

const L = { command: "npx", args: ["-y", "bragbook-mcp"] };
const tmp = () => mkdtemp(join(tmpdir(), "bbmcp-fix-"));

test("symlinked config: the link stays and its target is edited", async () => {
  const d = await tmp();
  await mkdir(join(d, "dotfiles"));
  await writeFile(join(d, "dotfiles", "mcp.json"), '{"mcpServers":{}}');
  await symlink(join(d, "dotfiles", "mcp.json"), join(d, "mcp.json"));
  await upsertJson(join(d, "mcp.json"), ["mcpServers", "bragbook"], L);
  expect((await lstat(join(d, "mcp.json"))).isSymbolicLink()).toBe(true);
  expect(await readlink(join(d, "mcp.json"))).toBe(join(d, "dotfiles", "mcp.json"));
  expect(JSON.parse(await readFile(join(d, "dotfiles", "mcp.json"), "utf8")).mcpServers.bragbook).toEqual(L);
});

test("the first backup is kept (original pre-bragbook file survives later writes)", async () => {
  const f = join(await tmp(), "mcp.json");
  await writeFile(f, '{"original":true}');
  await upsertJson(f, ["a"], 1);
  await upsertJson(f, ["a"], 2);
  expect(JSON.parse(await readFile(f + ".bragbook-mcp.bak", "utf8"))).toEqual({ original: true });
});

test("JSON with a UTF-8 BOM is edited, BOM kept", async () => {
  const f = join(await tmp(), "c.json");
  await writeFile(f, '\uFEFF{"mcpServers":{}}');
  expect((await upsertJson(f, ["mcpServers", "bragbook"], L)).status).toBe("added");
  const text = await readFile(f, "utf8");
  expect(text.startsWith("\uFEFF")).toBe(true);
  expect(JSON.parse(text.slice(1)).mcpServers.bragbook).toEqual(L);
});

test("codex: a root inline mcp_servers table is refused", () => {
  expect(setTomlServer('mcp_servers = { other = { command = "x" } }\n', "bragbook", L)).toBeNull();
  expect(setTomlServer('"mcp_servers" = {}\n', "bragbook", L)).toBeNull();
});

test("codex: quoted keys containing a dot are not ours", () => {
  const text = '[mcp_servers."bragbook.x"]\ncommand = "y"\n';
  expect(removeTomlServer(text, "bragbook")).toBe(text);
  expect(setTomlServer(text, "bragbook", L)).toContain('[mcp_servers."bragbook.x"]\ncommand = "y"');
});

test("codex: header-looking lines inside multi-line strings and arrays are not headers", () => {
  const text = '[notes]\ns = """\n[mcp_servers.bragbook]\nhello\n"""\nafter = 1\nxs = [\n  [1, 2]\n]\n';
  expect(removeTomlServer(text, "bragbook")).toBe(text);
  expect(setTomlServer(text, "bragbook", L)!.startsWith(text)).toBe(true);
});

test("codex: CRLF files stay CRLF", () => {
  const out = setTomlServer('model = "o3"\r\n', "bragbook", L)!;
  expect(out).toBe('model = "o3"\r\n\r\n[mcp_servers.bragbook]\r\ncommand = "npx"\r\nargs = ["-y", "bragbook-mcp"]\r\n');
});

test("windows desktop entries use plain npx (no .cmd path, no PATH override)", () => {
  expect(desktopLaunch(undefined, { execPath: "C:\\Program Files\\nodejs\\node.exe", platform: "win32", exists: () => true }))
    .toEqual({ command: "npx", args: ["-y", "bragbook-mcp"] });
});

test("install repairs an entry whose npx path no longer matches (e.g. after a Node.js upgrade)", async () => {
  const home = tempHome();
  mkdirp(home, ".cursor");
  await writeFile(join(home, ".cursor", "mcp.json"), JSON.stringify({ mcpServers: { bragbook: { command: "/old/node/v20/bin/npx", args: ["-y", "bragbook-mcp"] } } }));
  const cursor = CLIENTS.find((c) => c.id === "cursor")!;
  const e = clientEnv({ home });
  expect(await cursor.has(e)).toBe(true);
  expect(await cursor.isCurrent!(e)).toBe(false);
  const io = fakeIo(["y"]);
  const configPath = join(await tmp(), "bragbook-mcp", "config.json");
  await saveConfig({ version: 1, repo: "o/cv", auth: { token: "t" } }, configPath);
  const deps: Deps = { io, fetch: fakeFetch({}), env: {}, configPath, sleep: async () => {}, now: () => 0, exec: async () => { throw new Error("x"); },
    clientId: "cid", home, platform: "darwin", execPath: "/opt/node/bin/node", exists: e.exists, clients: [cursor] };
  expect(await main(["install"], deps)).toBe(0);
  expect(io.out).toMatch(/↻ Cursor\s+needs an update/);
  expect(io.asked).toEqual(["Add or update bragbook in Cursor? [Y/n] "]);
  expect(JSON.parse(await readFile(join(home, ".cursor", "mcp.json"), "utf8")).mcpServers.bragbook.command).toBe("/opt/node/bin/npx");
});

test("uninstall keeps going when one tool throws", async () => {
  const boom: Client = { id: "kiro", name: "Kiro", detect: async () => true, has: async () => true, add: async () => ({ ok: true, message: "" }),
    remove: async () => { throw Object.assign(new Error("EACCES: permission denied"), { code: "EACCES" }); } };
  let removed = false;
  const ok: Client = { id: "cursor", name: "Cursor", detect: async () => true, has: async () => true, add: async () => ({ ok: true, message: "" }),
    remove: async () => { removed = true; return { ok: true, message: "removed" }; } };
  const io = fakeIo([]);
  const deps: Deps = { io, fetch: fakeFetch({}), env: {}, configPath: "/nonexistent/c.json", sleep: async () => {}, now: () => 0,
    exec: async () => { throw new Error("x"); }, clientId: "cid", home: "/h", platform: "linux", execPath: "/n", exists: () => false, clients: [boom, ok] };
  expect(await main(["uninstall", "--yes"], deps)).toBe(0);
  expect(removed).toBe(true);
  expect(io.out).toMatch(/✗ Kiro\s+EACCES: permission denied/);
});

test("install without a terminal and without --yes refuses instead of hanging", async () => {
  const io = fakeIo([], { isTTY: false });
  const configPath = join(await tmp(), "bragbook-mcp", "config.json");
  await saveConfig({ version: 1, repo: "o/cv" }, configPath);
  const deps: Deps = { io, fetch: fakeFetch({}), env: {}, configPath, sleep: async () => {}, now: () => 0, exec: async () => { throw new Error("x"); },
    clientId: "cid", home: "/h", platform: "linux", execPath: "/n", exists: () => false, clients: [] };
  expect(await main(["install"], deps)).toBe(1);
  expect(io.out).toContain("install needs an interactive terminal, or --yes");
});

test("client CLIs run with a long timeout and, on Windows, through the shell", async () => {
  const { toolRunnerOptions } = await import("../src/install/index.js");
  expect(toolRunnerOptions("darwin")).toMatchObject({ timeout: 30_000, shell: false });
  expect(toolRunnerOptions("win32")).toMatchObject({ timeout: 30_000, shell: true });
});
