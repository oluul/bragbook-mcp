import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { saveConfig } from "../src/auth/config.js";
import { main, type Deps } from "../src/cli/main.js";
import { fakeClients, type FakeClientState } from "./helpers/fakeClient.js";
import { fakeFetch, json } from "./helpers/fakeFetch.js";
import { fakeIo } from "./helpers/fakeIo.js";
import type { ClientId } from "../src/install/clients.js";

async function setupDeps(spec: Partial<Record<ClientId, FakeClientState>>, answers: string[] = [], configured = true) {
  const io = fakeIo(answers);
  const { clients, isInstalled } = fakeClients(spec);
  const fetch = fakeFetch({ "GET https://api.github.com/repos/o/cv": () => json({}, 200, { "x-ratelimit-remaining": "4999" }) });
  const configPath = join(await mkdtemp(join(tmpdir(), "bbmcp-")), "bragbook-mcp", "config.json");
  if (configured) await saveConfig({ version: 1, repo: "o/cv", level: "full", auth: { token: "t", login: "me" } }, configPath);
  const deps: Deps = { io, fetch, env: {}, configPath, sleep: async () => {}, now: () => 0, exec: async () => { throw new Error("x"); },
    clientId: "cid", home: "/h", platform: "linux", execPath: "/n/node", exists: () => false, clients };
  return { io, deps, fetch, isInstalled };
}

test("later tool: asks only about Codex and never signs in", async () => {
  const { io, deps, fetch, isInstalled } = await setupDeps({ "claude-code": { installed: true }, codex: {} }, ["y"]);
  expect(await main(["install"], deps)).toBe(0);
  expect(io.out).toMatch(/✓ Claude Code\s+already added/);
  expect(io.out).toMatch(/\+ Codex \(CLI, app, IDE\)\s+found, not added yet/);
  expect(io.asked).toEqual(["Add bragbook to Codex (CLI, app, IDE)? [Y/n] "]);
  expect(isInstalled("codex")).toBe(true);
  expect(fetch.calls.some((c) => c.includes("login"))).toBe(false);
});

test("Enter means yes; n changes nothing", async () => {
  const a = await setupDeps({ cursor: {} }, [""]);
  await main(["install"], a.deps);
  expect(a.isInstalled("cursor")).toBe(true);
  const b = await setupDeps({ cursor: {} }, ["n"]);
  await main(["install"], b.deps);
  expect(b.isInstalled("cursor")).toBe(false);
  expect(b.io.out).toContain("https://github.com/oluul/bragbook-mcp#add-it-to-other-ai-tools");
});

test("one tool failing doesn't stop the others", async () => {
  const { io, deps, isInstalled } = await setupDeps({ "claude-code": { fail: true }, cursor: {} }, ["y"]);
  expect(await main(["install"], deps)).toBe(0);
  expect(io.out).toMatch(/✗ Claude Code\s+claude mcp add failed: boom/);
  expect(io.out).toContain("    claude mcp add -s user bragbook -- npx -y bragbook-mcp");
  expect(io.out).toMatch(/✓ Cursor\s+added — restart Cursor/);
  expect(isInstalled("cursor")).toBe(true);
});

test("nothing new → no question; nothing found → manual hint", async () => {
  const a = await setupDeps({ cursor: { installed: true } });
  expect(await main(["install"], a.deps)).toBe(0);
  expect(a.io.asked).toEqual([]);
  expect(a.io.out).toContain("bragbook is already added to every AI tool found.");
  const b = await setupDeps({ cursor: { detected: false } });
  await main(["install"], b.deps);
  expect(b.io.out).toContain("No supported AI tools found on this computer.");
  expect(b.io.out).not.toContain("Cursor");
});

test("--only and --yes", async () => {
  const { io, deps, isInstalled } = await setupDeps({ cursor: {}, codex: {} });
  expect(await main(["install", "--only", "cursor", "--yes"], deps)).toBe(0);
  expect(io.asked).toEqual([]);
  expect(isInstalled("cursor")).toBe(true);
  expect(isInstalled("codex")).toBe(false);
});

test("--only bogus → exit 2 listing valid ids", async () => {
  const { io, deps } = await setupDeps({});
  expect(await main(["install", "--only", "nope"], deps)).toBe(2);
  expect(io.out).toContain("Unknown tool: nope. Valid: claude-code, claude-desktop, codex, cursor, vscode, windsurf, kiro, gemini, copilot-cli");
});

test("--level public adds the bragbook-public entry", async () => {
  const { deps, isInstalled } = await setupDeps({ cursor: { installed: true } });
  await main(["install", "--level", "public", "--yes"], deps);
  expect(isInstalled("cursor", "bragbook-public")).toBe(true);
});

test("install before setup → exit 1 with hint", async () => {
  const { io, deps } = await setupDeps({ cursor: {} }, [], false);
  expect(await main(["install"], deps)).toBe(1);
  expect(io.out).toContain("Not set up yet. Run `npx bragbook-mcp setup` first.");
});

test("uninstall removes ours from tools that have it", async () => {
  const { io, deps, isInstalled } = await setupDeps({ cursor: { installed: true }, codex: {} }, ["y"]);
  expect(await main(["uninstall"], deps)).toBe(0);
  expect(io.asked).toEqual(["Remove bragbook from Cursor? [Y/n] "]);
  expect(isInstalled("cursor")).toBe(false);
});

test("status lists tools and hints at install", async () => {
  const { io, deps } = await setupDeps({ "claude-code": { installed: true }, codex: {} });
  expect(await main(["status"], deps)).toBe(0);
  expect(io.out).toContain("AI tools:");
  expect(io.out).toMatch(/Claude Code\s+bragbook added/);
  expect(io.out).toMatch(/Codex \(CLI, app, IDE\)\s+not added/);
  expect(io.out).toContain("Run `npx bragbook-mcp install` to add bragbook to Codex (CLI, app, IDE).");
});

test("logout hints at uninstall when tools still have bragbook", async () => {
  const { io, deps } = await setupDeps({ cursor: { installed: true } });
  await main(["logout"], deps);
  expect(io.out).toContain("bragbook is still listed in your AI tools; run `npx bragbook-mcp uninstall` to remove it.");
});
