import { expect, test } from "vitest";
import { GitHubSource } from "../src/source/github.js";
import { AuthError, NotFoundError } from "../src/source/types.js";
import { fakeFetch, json } from "./helpers/fakeFetch.js";

const API = "https://api.github.com";
const routes = () => ({
  [`GET ${API}/repos/o/r`]: () => json({ default_branch: "main" }),
  [`GET ${API}/repos/o/r/git/trees/main?recursive=1`]: () =>
    json({ tree: [
      { path: "data", type: "tree", sha: "t0" },
      { path: "data/a.md", type: "blob", sha: "sha1" },
      { path: "data/项目/b.md", type: "blob", sha: "sha3" },
      { path: "inbox/b.md", type: "blob", sha: "sha2" },
    ] }),
  [`GET ${API}/repos/o/r/git/blobs/sha1`]: () => new Response("A"),
});

test("lists via tree, reads blobs once per sha, refreshes tree after ttl", async () => {
  let t = 0;
  const f = fakeFetch(routes());
  const s = new GitHubSource({ repo: "o/r", token: async () => "tok", fetch: f, now: () => t });
  expect(await s.list("data/")).toEqual(["data/a.md", "data/项目/b.md"]);
  expect(await s.read("data/a.md")).toBe("A");
  await s.read("data/a.md");
  expect(f.calls.filter((c) => c.includes("/git/blobs/")).length).toBe(1);
  await s.list("data/");
  expect(f.calls.filter((c) => c.includes("/git/trees/")).length).toBe(1);
  t = 61_000;
  await s.list("data/");
  expect(f.calls.filter((c) => c.includes("/git/trees/")).length).toBe(2);
  expect(f.calls.filter((c) => c === `GET ${API}/repos/o/r`).length).toBe(1);
  const req = f.lastRequest;
  expect(req.headers.get("authorization")).toBe("Bearer tok");
  expect(req.headers.get("x-github-api-version")).toBe("2022-11-28");
  expect(req.headers.get("user-agent")).toMatch(/^bragbook-mcp\/\d/);
  expect(f.requests.find((r) => r.url.includes("/git/blobs/"))!.headers.get("accept")).toBe("application/vnd.github.raw");
});

test("unknown path → NotFoundError", async () => {
  const s = new GitHubSource({ repo: "o/r", token: async () => "tok", fetch: fakeFetch(routes()) });
  await expect(s.read("data/missing.md")).rejects.toBeInstanceOf(NotFoundError);
});

test("401 → AuthError, 404 repo → NotFoundError, 500 → Error with status", async () => {
  const mk = (status: number) => new GitHubSource({ repo: "o/r", token: async () => "tok",
    fetch: fakeFetch({ [`GET ${API}/repos/o/r`]: () => json({ message: "Bad" }, status) }) });
  await expect(mk(401).list("data/")).rejects.toBeInstanceOf(AuthError);
  await expect(mk(404).list("data/")).rejects.toBeInstanceOf(NotFoundError);
  await expect(mk(500).list("data/")).rejects.toThrow("GitHub API 500: Bad");
});

test("token errors propagate (e.g. not signed in)", async () => {
  const s = new GitHubSource({ repo: "o/r", token: async () => { throw new AuthError("none"); }, fetch: fakeFetch(routes()) });
  await expect(s.list("data/")).rejects.toBeInstanceOf(AuthError);
});
