import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { beforeAll, expect, test } from "vitest";
import { Library } from "../src/core/library.js";
import { createServer, normalizeDocPath } from "../src/core/server.js";
import { AuthError, type Source } from "../src/source/types.js";
import { full, pub } from "./helpers/fixture.js";

const now = () => new Date("2026-11-15T00:00:00Z");

async function connect(library: Library): Promise<Client> {
  const server = createServer(library, { repo: "o/r", now });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

const text = (r: any): string => r.content[0].text;

let client: Client;
let fullClient: Client;
beforeAll(async () => {
  client = await connect(pub);
  fullClient = await connect(full);
});

test("exactly five read-only tools", async () => {
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual(["get_document", "get_profile", "get_timeline", "list_projects", "search"]);
  expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  expect(tools.every((t) => (t.description ?? "").length > 20)).toBe(true);
});

test("instructions carry level and repo", () => {
  expect(client.getInstructions()).toBe(
    "bragbook-mcp gives read-only access to a career record kept with bragbook (repository o/r). Access level: public. " +
      "Only content the owner marked as public is visible. Start with get_profile or get_timeline, use list_projects or search " +
      "to find material, then get_document for details. Only state facts these tools return; do not invent numbers, technologies or results.");
  expect(fullClient.getInstructions()).toContain("Access level: full. Start with");
});

test.each(["data/../memory/preferences.md", "/etc/passwd", "data\\projects\\design-system.md", "%2e%2e/memory/preferences.md",
           "data/%2e%2e/memory/preferences.md", "inbox/2026-01-10-x.md", "data/projects/secret.md", "data/nope.md",
           "DATA/profile.md", "data/notes.txt", "%E0%A4%A"])("get_document %s → not found", async (p) => {
  const r = await client.callTool({ name: "get_document", arguments: { path: p } });
  expect(r.isError).toBe(true);
  expect(text(r)).toBe(`Not found: ${p}. Use get_timeline or list_projects to find document paths.`);
});

test("get_document returns filtered markdown and front matter; data/ prefix optional", async () => {
  const r = await client.callTool({ name: "get_document", arguments: { path: "projects/design-system.md" } });
  const s = r.structuredContent as any;
  expect(s.path).toBe("data/projects/design-system.md");
  expect(s.front_matter).toMatchObject({ name: "设计系统建设", visibility: "public-ok" });
  expect(s.markdown).not.toContain("某银行");
  expect(JSON.parse(text(r))).toEqual(s);
});

test("get_timeline, list_projects, search, get_profile return structured results", async () => {
  const t = (await fullClient.callTool({ name: "get_timeline", arguments: { from: "2021-01", to: "2021-12" } })).structuredContent as any;
  expect(t.entries.some((e: any) => e.kind === "gap")).toBe(true);
  const p = (await client.callTool({ name: "list_projects", arguments: { skill: "react" } })).structuredContent as any;
  expect(p.projects.map((x: any) => x.name)).toEqual(["设计系统建设"]);
  const s = (await client.callTool({ name: "search", arguments: { query: "组件库", limit: 2 } })).structuredContent as any;
  expect(s.results.length).toBeLessThanOrEqual(2);
  const pr = (await client.callTool({ name: "get_profile", arguments: {} })).structuredContent as any;
  expect(pr).toMatchObject({ found: true, basics: { 姓名: "林舟（Zhou Lin）" } });
});

test("get_timeline rejects a bad month format", async () => {
  const r = await client.callTool({ name: "get_timeline", arguments: { from: "2021" } });
  expect(r.isError).toBe(true);
});

test("get_profile without a visible profile is not an error", async () => {
  const empty: Source = { list: async () => [], read: async () => "" };
  const c = await connect(new Library(empty, "public"));
  const r = await c.callTool({ name: "get_profile", arguments: {} });
  expect(r.isError).toBeFalsy();
  expect(r.structuredContent).toEqual({ found: false });
});

test("auth failure becomes a setup hint, not a crash", async () => {
  const failing: Source = { list: async () => { throw new AuthError("401"); }, read: async () => "" };
  const c = await connect(new Library(failing, "full"));
  for (const name of ["get_timeline", "get_profile"]) {
    const r = await c.callTool({ name, arguments: {} });
    expect(r.isError).toBe(true);
    expect(text(r)).toBe("Not signed in to GitHub, or the sign-in has expired. Run `npx bragbook-mcp setup` in a terminal, then restart this MCP server.");
  }
});

test("other source errors are reported", async () => {
  const failing: Source = { list: async () => { throw new Error("GitHub API 500: boom"); }, read: async () => "" };
  const c = await connect(new Library(failing, "full"));
  const r = await c.callTool({ name: "search", arguments: { query: "x" } });
  expect(r.isError).toBe(true);
  expect(text(r)).toBe("Could not read the library from GitHub: GitHub API 500: boom");
});

test("normalizeDocPath", () => {
  expect(normalizeDocPath("projects/a.md")).toBe("data/projects/a.md");
  expect(normalizeDocPath("data/a.md")).toBe("data/a.md");
  expect(normalizeDocPath("data/./a.md")).toBeNull();
  expect(normalizeDocPath("data/a\u0000.md")).toBeNull();
});
