import { existsSync } from "node:fs";
import { mkdtemp, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { expect, test } from "vitest";
import { saveConfig } from "../src/auth/config.js";
import { main, type Deps } from "../src/cli/main.js";
import { Library } from "../src/core/library.js";
import { createServer } from "../src/core/server.js";
import { logError, logPath, readRecentErrors, redact } from "../src/diagnostics/log.js";
import { fakeClients } from "./helpers/fakeClient.js";
import { fakeFetch, json } from "./helpers/fakeFetch.js";
import { fakeIo } from "./helpers/fakeIo.js";

const tmpFile = async () => join(await mkdtemp(join(tmpdir(), "bbmcp-log-")), "bragbook-mcp.log");

test("redact hides tokens", () => {
  expect(redact("bad ghu_" + "a".repeat(36) + " and Bearer abc.def")).toBe("bad [redacted] and [redacted]");
  expect(redact("github_pat_" + "x".repeat(40))).toBe("[redacted]");
});

test("logPath sits next to the config", () => {
  expect(logPath("/c/bragbook-mcp/config.json")).toBe(join("/c/bragbook-mcp", "bragbook-mcp.log"));
});

test("logError appends JSON lines, redacts, never throws", async () => {
  const f = await tmpFile();
  await logError(f, "tool:search", Object.assign(new Error("GitHub API 500: ghs_" + "b".repeat(36)), { status: 500 }), new Date("2026-11-29T00:00:00Z"));
  await logError(f, "setup", "plain string");
  const [a, b] = await readRecentErrors(f);
  expect(a).toMatchObject({ time: "2026-11-29T00:00:00.000Z", where: "tool:search", name: "Error", message: "GitHub API 500: [redacted]", status: 500 });
  expect(a.version).toBeTruthy();
  expect(b).toMatchObject({ where: "setup", message: "plain string" });
  await expect(logError("/nonexistent/dir/x.log", "w", new Error("x"))).resolves.toBeUndefined();
  expect(await readRecentErrors("/nonexistent/x.log")).toEqual([]);
});

test("logError rotates past 256 KB and keeps the last n", async () => {
  const f = await tmpFile();
  await writeFile(f, "x".repeat(300 * 1024) + "\n");
  await logError(f, "w", new Error("after rotate"));
  expect(existsSync(f + ".1")).toBe(true);
  expect((await stat(f)).size).toBeLessThan(1024);
  for (let i = 0; i < 25; i++) await logError(f, "w", new Error(`e${i}`));
  const recent = await readRecentErrors(f);
  expect(recent.length).toBe(20);
  expect(recent[19].message).toBe("e24");
});

test("server reports tool errors to onError", async () => {
  const failing = { list: async () => { throw new Error("boom"); }, read: async () => "" };
  const seen: [string, string][] = [];
  const server = createServer(new Library(failing, "full"), { repo: "o/r", onError: (tool, e) => seen.push([tool, (e as Error).message]) });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "t", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  await client.callTool({ name: "search", arguments: { query: "secret words" } });
  expect(seen).toEqual([["search", "boom"]]);
});

test("doctor prints a report without the token", async () => {
  const configPath = join(await mkdtemp(join(tmpdir(), "bbmcp-")), "bragbook-mcp", "config.json");
  await saveConfig({ version: 1, repo: "o/cv", level: "full", auth: { token: "ghu_secretsecretsecretsecretsecret00", login: "me" } }, configPath);
  await logError(logPath(configPath), "tool:get_timeline", new Error("GitHub API 502: Bad Gateway"));
  const io = fakeIo([]);
  const { clients } = fakeClients({ "claude-code": { installed: true }, cursor: {}, codex: { detected: false } });
  const deps: Deps = { io, configPath, env: {}, sleep: async () => {}, now: () => 0, exec: async () => { throw new Error("x"); }, clientId: "cid",
    home: "/h", platform: "darwin", execPath: "/n/node", exists: () => false, clients,
    fetch: fakeFetch({ "GET https://api.github.com/repos/o/cv": () => json({}, 200, { "x-ratelimit-remaining": "4999" }) }) };
  expect(await main(["doctor"], deps)).toBe(0);
  for (const s of ["bragbook-mcp ", "Node ", `Config: ${configPath} (found)`, "Sign-in: saved @me", "Repository: o/cv (full)",
                   "GitHub: reachable (rate limit 4999 left)", "Claude Code", "added", "Cursor", "not added", "Codex (CLI, app, IDE)", "not found",
                   "GitHub API 502: Bad Gateway", "https://github.com/oluul/bragbook-mcp/issues/new"]) expect(io.out).toContain(s);
  expect(io.out).not.toContain("ghu_secret");
});

test("doctor without config still reports", async () => {
  const io = fakeIo([]);
  const deps: Deps = { io, configPath: "/nonexistent/bragbook-mcp/config.json", env: {}, sleep: async () => {}, now: () => 0,
    exec: async () => { throw new Error("x"); }, clientId: "cid", home: "/h", platform: "linux", execPath: "/n/node", exists: () => false, clients: [],
    fetch: fakeFetch({}) };
  expect(await main(["doctor"], deps)).toBe(0);
  expect(io.out).toContain("(missing)");
  expect(io.out).toContain("Sign-in: none");
  expect(io.out).toContain("Recent errors: none");
});
