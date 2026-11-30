import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { loadConfig, saveConfig } from "../src/auth/config.js";
import { main, type Deps } from "../src/cli/main.js";
import { setup } from "../src/cli/setup.js";
import { VERSION } from "../src/version.js";
import { fakeFetch, json, type Handler } from "./helpers/fakeFetch.js";
import { fakeIo } from "./helpers/fakeIo.js";

const API = "https://api.github.com";
const tmpConfig = async () => join(await mkdtemp(join(tmpdir(), "bbmcp-")), "bragbook-mcp", "config.json");

function githubRoutes(): Record<string, Handler> {
  let installCalls = 0;
  return {
    "POST https://github.com/login/device/code": () =>
      json({ device_code: "d", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", interval: 5, expires_in: 900 }),
    "POST https://github.com/login/oauth/access_token": () => json({ access_token: "t", expires_in: 28800, refresh_token: "r" }),
    [`GET ${API}/user`]: () => json({ login: "me" }),
    [`GET ${API}/user/installations?per_page=100`]: () => json({ installations: installCalls++ === 0 ? [] : [{ id: 1 }] }),
    [`GET ${API}/user/installations/1/repositories?per_page=100`]: () => json({ repositories: [{ full_name: "o/other" }, { full_name: "o/cv" }] }),
    [`GET ${API}/repos/o/cv/contents/.bragbook/config.md`]: () => json({}),
    [`GET ${API}/repos/o/other/contents/.bragbook/config.md`]: () => json({ message: "Not Found" }, 404),
    [`GET ${API}/repos/o/cv`]: () => json({ default_branch: "main" }),
    [`GET ${API}/repos/o/cv/git/trees/main?recursive=1`]: () =>
      json({ tree: [{ path: "data/a.md", type: "blob", sha: "s1" }, { path: "data/b.md", type: "blob", sha: "s2" }] }),
    [`GET ${API}/repos/o/cv/git/blobs/s1`]: () => new Response("---\nvisibility: private\n---\nA"),
    [`GET ${API}/repos/o/cv/git/blobs/s2`]: () => new Response("---\nvisibility: public-ok\n---\nB"),
  };
}

async function deps(answers: string[], extra: Partial<Deps> = {}) {
  const io = fakeIo(answers);
  const d: Deps = { io, fetch: fakeFetch(githubRoutes()), env: {}, configPath: await tmpConfig(), sleep: async () => {}, now: () => 0,
    exec: async () => { throw new Error("no gh"); }, clientId: "cid", home: "/nonexistent-home", platform: "linux",
    execPath: "/nonexistent/node", exists: () => false, clients: [], ...extra };
  return { io, d };
}

test("setup: install prompt when no repos, bragbook repo first, config saved, snippets printed", async () => {
  const { io, d } = await deps(["", "1", "1"]); // Enter after install, repo #1, level full
  expect(await setup(d)).toBe(0);
  expect(io.out).toContain("Open https://github.com/login/device and enter the code: ABCD-1234");
  expect(io.out).toContain("Signed in as @me.");
  expect(io.opened).toEqual(["https://github.com/login/device", "https://github.com/apps/bragbook-mcp/installations/new"]);
  expect(io.out).toMatch(/1\) o\/cv \(bragbook\)\n\s*2\) o\/other\n/);
  expect(await loadConfig(d.configPath)).toEqual({ version: 1, repo: "o/cv", level: "full",
    auth: { token: "t", expires_at: new Date(28800_000).toISOString(), refresh_token: "r", login: "me" } });
  expect(io.out).toContain("Read 2 documents from o/cv.");
  expect(io.out).toContain("No supported AI tools found on this computer.");
  expect(io.out).toContain("claude mcp add -s user bragbook -- npx -y bragbook-mcp");
  expect(io.out).toContain('{"mcpServers":{"bragbook":{"command":"npx","args":["-y","bragbook-mcp"]}}}');
  expect(io.out).toContain(`Config saved to ${d.configPath}.`);
});

test("setup re-asks on invalid repo number and level; public counts public docs", async () => {
  const { io, d } = await deps(["", "9", "x", "1", "", "3", "2"]);
  expect(await setup(d)).toBe(0);
  expect(await loadConfig(d.configPath)).toMatchObject({ repo: "o/cv", level: "public" });
  expect(io.out).toContain("Read 1 document from o/cv.");
  expect(io.asked.filter((q) => q.startsWith("Repository number")).length).toBe(3);
  expect(io.asked.filter((q) => q.startsWith("Access level")).length).toBe(3);
});

test("setup can be quit at the install step", async () => {
  const { io, d } = await deps(["q"]);
  const routes = githubRoutes();
  routes[`GET ${API}/user/installations?per_page=100`] = () => json({ installations: [] });
  d.fetch = fakeFetch(routes);
  expect(await setup(d)).toBe(1);
  expect(await loadConfig(d.configPath)).toBeNull();
  expect(io.out).toContain("https://github.com/apps/bragbook-mcp/installations/new");
});

test("setup refuses non-TTY", async () => {
  const { d } = await deps([]);
  d.io = fakeIo([], { isTTY: false });
  expect(await setup(d)).toBe(1);
  expect((d.io as any).out).toContain("setup needs an interactive terminal");
});

test("--level bogus and bad --repo → exit 2", async () => {
  const { io, d } = await deps([]);
  expect(await main(["--level", "bogus"], d)).toBe(2);
  expect(await main(["--repo", "not a repo"], d)).toBe(2);
  expect(await main(["--nope"], d)).toBe(2);
  expect(io.out).toMatch(/--level must be public or full/);
});

test("--version and --help", async () => {
  const { io, d } = await deps([]);
  expect(await main(["--version"], d)).toBe(0);
  expect(io.out).toContain(VERSION);
  expect(await main(["--help"], d)).toBe(0);
  for (const w of ["setup", "status", "logout", "--repo", "--level"]) expect(io.out).toContain(w);
});

test("status reports sign-in, repo, level, readability", async () => {
  const { io, d } = await deps([]);
  await saveConfig({ version: 1, repo: "o/cv", level: "full", auth: { token: "t", login: "me" } }, d.configPath);
  expect(await main(["status"], d)).toBe(0);
  for (const s of ["Signed in: @me (saved)", "Repository: o/cv", "Access level: full", `Config: ${d.configPath}`, "Repository is readable."])
    expect(io.out).toContain(s);
});

test("status without sign-in exits 1 with the setup hint", async () => {
  const { io, d } = await deps([]);
  expect(await main(["status"], d)).toBe(1);
  expect(io.out).toContain("npx bragbook-mcp setup");
});

test("logout removes the config file", async () => {
  const { io, d } = await deps([]);
  await saveConfig({ version: 1, repo: "o/cv", auth: { token: "t" } }, d.configPath);
  expect(await main(["logout"], d)).toBe(0);
  expect(await loadConfig(d.configPath)).toBeNull();
  expect(io.out).toContain(`Signed out and removed ${d.configPath}.`);
  expect(io.out).toContain("https://github.com/settings/apps/authorizations");
});

test("setup with a saved valid sign-in skips the browser on Y", async () => {
  const { io, d } = await deps(["y", "", "1", "1"]);
  await saveConfig({ version: 1, repo: "o/cv", level: "full", auth: { token: "t0", login: "me" } }, d.configPath);
  expect(await setup(d)).toBe(0);
  expect(io.asked[0]).toBe("Signed in as @me. Keep this sign-in? [Y/n] ");
  expect((d.fetch as any).calls.some((c: string) => c.includes("/login/device/code"))).toBe(false);
  expect(await loadConfig(d.configPath)).toMatchObject({ repo: "o/cv", auth: { token: "t0" } });
});

test("setup with a saved sign-in: n signs in again", async () => {
  const { d } = await deps(["n", "", "1", "1"]);
  await saveConfig({ version: 1, repo: "o/cv", auth: { token: "t0" } }, d.configPath);
  expect(await setup(d)).toBe(0);
  expect((d.fetch as any).calls.some((c: string) => c.includes("/login/device/code"))).toBe(true);
  expect(await loadConfig(d.configPath)).toMatchObject({ auth: { token: "t" } });
});

test("setup ends by adding to detected tools", async () => {
  const { fakeClients } = await import("./helpers/fakeClient.js");
  const { clients, isInstalled } = fakeClients({ cursor: {} });
  const { io, d } = await deps(["", "1", "1", "y"], { clients });
  expect(await setup(d)).toBe(0);
  expect(io.out).toMatch(/✓ Cursor\s+added — restart Cursor/);
  expect(isInstalled("cursor")).toBe(true);
  expect(io.out).not.toContain("To add it by hand");
});
