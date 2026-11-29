import { mkdtemp, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { configPath, deleteConfig, loadConfig, saveConfig, type Config } from "../src/auth/config.js";
import { CLIENT_ID, pollForToken, refreshAuth, requestDeviceCode } from "../src/auth/device.js";
import { isBragbookRepo, listReadableRepos } from "../src/auth/repos.js";
import { resolveToken } from "../src/auth/resolve.js";
import { AuthError } from "../src/source/types.js";
import { fakeFetch, json } from "./helpers/fakeFetch.js";

const DEVICE = "POST https://github.com/login/device/code";
const TOKEN = "POST https://github.com/login/oauth/access_token";
const API = "https://api.github.com";
const noSleep = async () => {};
const code = { device_code: "d", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", interval: 5, expires_in: 900 };

test("default client id is the bragbook-mcp app", () => {
  expect(CLIENT_ID).toBe(process.env.BRAGBOOK_GITHUB_CLIENT_ID ?? "Iv23lir5aXSCRkLZQdue");
});

test("config path: XDG, home, Windows", () => {
  expect(configPath({ XDG_CONFIG_HOME: "/x" }, "linux", "/home/u")).toBe(join("/x", "bragbook-mcp", "config.json"));
  expect(configPath({}, "darwin", "/Users/u")).toBe(join("/Users/u", ".config", "bragbook-mcp", "config.json"));
  expect(configPath({ APPDATA: "C:\\AppData" }, "win32", "C:\\Users\\u")).toBe(join("C:\\AppData", "bragbook-mcp", "config.json"));
});

test("config written with 0600, read back, deleted", async () => {
  const p = join(await mkdtemp(join(tmpdir(), "bbmcp-")), "bragbook-mcp", "config.json");
  expect(await loadConfig(p)).toBeNull();
  await saveConfig({ version: 1, repo: "o/r", level: "full" }, p);
  expect((await stat(p)).mode & 0o777).toBe(0o600);
  expect((await stat(join(p, ".."))).mode & 0o777).toBe(0o700);
  expect(await loadConfig(p)).toEqual({ version: 1, repo: "o/r", level: "full" });
  expect(await deleteConfig(p)).toBe(true);
  expect(await deleteConfig(p)).toBe(false);
});

test("device code request sends client id as JSON", async () => {
  const f = fakeFetch({ [DEVICE]: async (r) => { expect(await r.json()).toEqual({ client_id: "cid" }); return json(code); } });
  expect(await requestDeviceCode(f, "cid")).toEqual(code);
  expect(f.lastRequest.headers.get("accept")).toBe("application/json");
});

test("device flow handles pending and slow_down", async () => {
  const answers = [{ error: "authorization_pending" }, { error: "slow_down", interval: 10 },
    { access_token: "t", expires_in: 28800, refresh_token: "r", refresh_token_expires_in: 15897600 }];
  const f = fakeFetch({ [TOKEN]: async (r) => {
    expect(await r.json()).toMatchObject({ client_id: "cid", device_code: "d", grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
    return json(answers.shift());
  } });
  const waits: number[] = [];
  const a = await pollForToken(f, "cid", code, async (ms) => { waits.push(ms); }, () => 0);
  expect(waits).toEqual([5000, 5000, 10000]);
  expect(a).toEqual({ token: "t", expires_at: new Date(28800_000).toISOString(), refresh_token: "r",
    refresh_expires_at: new Date(15897600_000).toISOString() });
});

test("non-expiring tokens have no expires_at", async () => {
  const f = fakeFetch({ [TOKEN]: () => json({ access_token: "t" }) });
  expect(await pollForToken(f, "cid", code, noSleep)).toEqual({ token: "t" });
});

test("access_denied and expired_token give clear errors", async () => {
  await expect(pollForToken(fakeFetch({ [TOKEN]: () => json({ error: "access_denied" }) }), "cid", code, noSleep)).rejects.toThrow(/denied/i);
  await expect(pollForToken(fakeFetch({ [TOKEN]: () => json({ error: "expired_token" }) }), "cid", code, noSleep)).rejects.toThrow(/expired/i);
});

test("refresh uses no client secret; failure → AuthError", async () => {
  const f = fakeFetch({ [TOKEN]: async (r) => {
    const body = await r.json();
    expect(body).toEqual({ client_id: "cid", grant_type: "refresh_token", refresh_token: "r" });
    return json({ access_token: "t2", expires_in: 100, refresh_token: "r2" });
  } });
  expect(await refreshAuth(f, "cid", { token: "t", refresh_token: "r", login: "me" }, () => 0))
    .toEqual({ token: "t2", expires_at: new Date(100_000).toISOString(), refresh_token: "r2", login: "me" });
  const bad = fakeFetch({ [TOKEN]: () => json({ error: "bad_refresh_token" }) });
  await expect(refreshAuth(bad, "cid", { token: "t", refresh_token: "r" })).rejects.toBeInstanceOf(AuthError);
  await expect(refreshAuth(bad, "cid", { token: "t" })).rejects.toBeInstanceOf(AuthError);
});

const base = { env: {} as Record<string, string | undefined>, fetch: fakeFetch({}), save: async () => {}, now: () => 0,
  exec: async (): Promise<string> => { throw new Error("no gh"); } };

test("resolveToken order: saved, GITHUB_TOKEN, gh", async () => {
  const saved: Config = { version: 1, auth: { token: "s" } };
  expect(await resolveToken({ ...base, config: saved, env: { GITHUB_TOKEN: "e" } })).toEqual({ token: "s", source: "saved" });
  expect(await resolveToken({ ...base, config: null, env: { GITHUB_TOKEN: "e" } })).toEqual({ token: "e", source: "GITHUB_TOKEN" });
  expect(await resolveToken({ ...base, config: null, exec: async () => "g\n" })).toEqual({ token: "g", source: "gh" });
  await expect(resolveToken({ ...base, config: null })).rejects.toBeInstanceOf(AuthError);
  await expect(resolveToken({ ...base, config: null, exec: async () => "  " })).rejects.toBeInstanceOf(AuthError);
});

test("resolveToken refreshes a token expiring within 5 minutes and saves it", async () => {
  const f = fakeFetch({ [TOKEN]: () => json({ access_token: "new", expires_in: 28800, refresh_token: "r2" }) });
  const config: Config = { version: 1, repo: "o/r", auth: { token: "old", expires_at: new Date(60_000).toISOString(), refresh_token: "r" } };
  let saved: Config | undefined;
  const r = await resolveToken({ ...base, config, fetch: f, now: () => 0, save: async (c) => { saved = c; } });
  expect(r).toEqual({ token: "new", source: "saved" });
  expect(saved).toMatchObject({ repo: "o/r", auth: { token: "new", refresh_token: "r2" } });
  expect(config.auth!.token).toBe("new");
});

test("resolveToken: failed refresh → AuthError (tools then show the setup hint)", async () => {
  const f = fakeFetch({ [TOKEN]: () => json({ error: "bad_refresh_token" }) });
  const config: Config = { version: 1, auth: { token: "old", expires_at: new Date(0).toISOString(), refresh_token: "r" } };
  await expect(resolveToken({ ...base, config, fetch: f, env: { GITHUB_TOKEN: "e" } })).rejects.toBeInstanceOf(AuthError);
});

test("listReadableRepos follows pagination; isBragbookRepo checks config file", async () => {
  const f = fakeFetch({
    [`GET ${API}/user/installations?per_page=100`]: () => json({ installations: [{ id: 7 }] }),
    [`GET ${API}/user/installations/7/repositories?per_page=100`]: () =>
      json({ repositories: [{ full_name: "o/a" }] }, 200, { link: `<${API}/user/installations/7/repositories?per_page=100&page=2>; rel="next"` }),
    [`GET ${API}/user/installations/7/repositories?per_page=100&page=2`]: () => json({ repositories: [{ full_name: "o/cv" }] }),
    [`GET ${API}/repos/o/cv/contents/.bragbook/config.md`]: () => json({}),
    [`GET ${API}/repos/o/a/contents/.bragbook/config.md`]: () => json({ message: "Not Found" }, 404),
  });
  expect(await listReadableRepos(f, "t")).toEqual(["o/a", "o/cv"]);
  expect(await isBragbookRepo(f, "t", "o/cv")).toBe(true);
  expect(await isBragbookRepo(f, "t", "o/a")).toBe(false);
});

test("tokenGetter: concurrent calls share one refresh; refresh saves only auth into the file on disk", async () => {
  const { tokenGetter } = await import("../src/cli/library.js");
  const p = join(await mkdtemp(join(tmpdir(), "bbmcp-")), "bragbook-mcp", "config.json");
  const old: Config = { version: 1, repo: "o/r", level: "full", auth: { token: "old", expires_at: new Date(0).toISOString(), refresh_token: "r" } };
  await saveConfig(old, p);
  await saveConfig({ ...old, repo: "o/newer" }, p); // setup ran again meanwhile
  let refreshes = 0;
  const f = fakeFetch({ [TOKEN]: async () => { refreshes++; await new Promise((r) => setTimeout(r, 5)); return json({ access_token: "new", expires_in: 28800, refresh_token: "r2" }); } });
  const deps = { io: null as any, fetch: f, env: {}, configPath: p, sleep: noSleep, now: () => 0, exec: async () => { throw 0; }, clientId: "cid", home: "/nonexistent-home", platform: "linux" as const, execPath: "/n/node", exists: () => false, clients: [] };
  const get = tokenGetter(deps, structuredClone(old));
  const tokens = await Promise.all([get(), get(), get(), get()]);
  expect(tokens.map((t) => t.token)).toEqual(["new", "new", "new", "new"]);
  expect(refreshes).toBe(1);
  expect(await loadConfig(p)).toMatchObject({ repo: "o/newer", auth: { token: "new", refresh_token: "r2" } });
});

test("tokenGetter: a newer token saved by another process is used instead of refreshing", async () => {
  const { tokenGetter } = await import("../src/cli/library.js");
  const p = join(await mkdtemp(join(tmpdir(), "bbmcp-")), "bragbook-mcp", "config.json");
  const stale: Config = { version: 1, repo: "o/r", auth: { token: "old", expires_at: new Date(0).toISOString(), refresh_token: "r" } };
  await saveConfig({ ...stale, auth: { token: "other", expires_at: new Date(99_999_999).toISOString(), refresh_token: "r9" } }, p);
  const f = fakeFetch({});
  const deps = { io: null as any, fetch: f, env: {}, configPath: p, sleep: noSleep, now: () => 0, exec: async () => { throw 0; }, clientId: "cid", home: "/nonexistent-home", platform: "linux" as const, execPath: "/n/node", exists: () => false, clients: [] };
  expect((await tokenGetter(deps, stale)()).token).toBe("other");
  expect(f.calls).toEqual([]);
});
