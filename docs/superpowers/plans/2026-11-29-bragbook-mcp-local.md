# bragbook-mcp (local, npx) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `bragbook-mcp` to npm: a read-only MCP server with five tools over a bragbook library on GitHub, run with `npx -y bragbook-mcp`, set up with `npx bragbook-mcp setup` (GitHub device-flow sign-in, no token to copy).

**Architecture:** A pure-TypeScript core (parse → privacy filter → query) reads documents through a two-method `Source` interface. `GitHubSource` implements it with the REST API (tree + blobs, cached). A small CLI wires it to the MCP stdio transport and provides `setup` / `status` / `logout`. The remote Cloudflare Worker (design §7, "Remote") reuses the core and is a **separate, later plan**.

**Tech Stack:** Node ≥ 20, TypeScript (strict, ESM, `NodeNext`), `@modelcontextprotocol/sdk` 1.x (`McpServer.registerTool`, `StdioServerTransport`, `InMemoryTransport` in tests), `zod`, `yaml`, vitest.

**Spec:** `docs/design.md`

## Global Constraints

- Runtime dependencies are exactly `@modelcontextprotocol/sdk`, `zod`, `yaml`. Everything else uses Node built-ins (`fetch`, `node:util` `parseArgs`, `node:readline/promises`, `node:child_process`, `node:fs/promises`).
- `package.json`: `"name": "bragbook-mcp"`, `"type": "module"`, `"bin": {"bragbook-mcp": "dist/cli.js"}`, `"engines": {"node": ">=20"}`, `"files": ["dist"]`, `"license": "MIT"`.
- All copy, docs, code comments and tool descriptions are in English.
- Exactly five tools: `get_profile`, `get_timeline`, `list_projects`, `search`, `get_document`. All read-only (`annotations: { readOnlyHint: true }`).
- Only `data/**/*.md` is ever readable. Never `inbox/`, `memory/`, `mentor/`, `.bragbook/`, rules.
- Levels: `public` (default) and `full`. `ask` and missing/invalid `visibility` count as not public.
- GitHub App: client ID `Iv23lir5aXSCRkLZQdue`, slug `bragbook-mcp`; override client ID with env `BRAGBOOK_GITHUB_CLIENT_ID`. No client secret anywhere.
- Network: only `GET https://api.github.com/...`, plus the two device-flow `POST`s to `https://github.com/login/device/code` and `https://github.com/login/oauth/access_token`. API headers: `Authorization: Bearer <token>`, `X-GitHub-Api-Version: 2022-11-28`, `User-Agent: bragbook-mcp/<version>`.
- Config file: `$XDG_CONFIG_HOME/bragbook-mcp/config.json`, else `~/.config/bragbook-mcp/config.json` (Windows: `%APPDATA%\bragbook-mcp\config.json`); dir mode `0o700`, file mode `0o600`, written atomically (temp file + rename).
- In `serve` mode stdout belongs to the MCP protocol; all logging goes to stderr.
- No local-clone / `--dir` mode (design §4). Tests use a fixture-directory `Source` that lives under `test/` only.

## Decisions this plan adds to the design (update `docs/design.md` in Task 9)

- `get_profile` returns `{ file, basics: Record<string,string>, sections: Record<string,string> }`: `basics` from `- key：value` / `- key: value` bullets under `## 基本信息`, `sections` = every `##` section's filtered text. (bragbook's profile is free text; fixed fields like `headline` would be guesses.)
- Gaps are computed **only at `full`**: at `public`, a hidden private job would show up as a false gap.
- At `public`, any line that links to a `data/` document that is not visible is removed (stops `timeline.md` / "主要项目" leaking private project names).
- `sources` is dropped from returned front matter at every level.
- Tool results: `structuredContent` plus `content: [{type:"text", text: JSON.stringify(result, null, 2)}]`.

## Review Focus

1. A `public-ok` file (e.g. `data/timeline.md`, an experience's "主要项目") linking to a private project → that line is gone at `public`. Test in Task 2.
2. An opening `<!-- private: … -->` with no closing `<!-- /private -->` → everything after the marker is removed at `public`. Test in Task 2.
3. Hostile `get_document` paths (`data/../memory/preferences.md`, `/etc/passwd`, `data\\x.md`, `%2e%2e/x`, `inbox/x.md`, `data/x.md` of a private file at `public`) → the same generic not-found result. Test in Task 5.
4. Not signed in, or the token expires / refresh fails mid-session → the server keeps running and every tool returns `isError` with "run `npx bragbook-mcp setup`". Tests in Tasks 5 and 7.
5. Messy files: CRLF line endings, no front matter, invalid YAML, `start: 2021` parsed as a number, full-width `：` in profile bullets. Tests in Tasks 1, 3 and 4.

---

## File structure

```
package.json  tsconfig.json  vitest.config.ts  LICENSE  README.md  .github/workflows/ci.yml
src/
  cli.ts                 #!/usr/bin/env node — calls main(process.argv.slice(2))
  version.ts             export const VERSION (read from package.json at build via import attributes)
  core/
    markdown.ts          front matter, sections, comment/mentor stripping
    privacy.ts           level filtering of one document + link-line removal
    library.ts           Library: Source → filtered Doc[]
    months.ts            YYYY-MM ⇄ month index
    timeline.ts          get_timeline
    projects.ts          list_projects
    search.ts            search
    profile.ts           get_profile
    server.ts            createServer(): McpServer with the five tools + instructions
  source/
    types.ts             Source interface, AuthError, NotFoundError
    github.ts            GitHubSource
  auth/
    config.ts            load/save/delete config file
    device.ts            device flow + refresh
    resolve.ts           token resolution: saved → GITHUB_TOKEN → gh auth token
    repos.ts             repos the app can read; bragbook detection
  cli/
    main.ts              parseArgs, dispatch serve|setup|status|logout|--help|--version
    serve.ts             stdio server
    setup.ts             interactive setup (injected io)
    status.ts  logout.ts
test/
  fixtures/library/      fictional library (see Task 2)
  helpers/dirSource.ts   Source over a directory (tests only)
  helpers/fakeFetch.ts   route table → Response
  *.test.ts
```

---

### Task 1: Scaffold and Markdown parsing

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`, `.gitignore` (`node_modules`, `dist`), `src/core/markdown.ts`
- Test: `test/markdown.test.ts`

**Interfaces:**
- Produces:
  - `interface Section { heading: string; level: number; text: string }` (text excludes the heading line; the part before the first heading is `{heading: "", level: 0}`)
  - `parseDocument(raw: string): { frontMatter: Record<string, unknown>; body: string; valid: boolean }` — normalises `\r\n` → `\n`; `valid` is false when front matter is missing or YAML fails (then `frontMatter = {}`, `body` = text after the front matter if a closing `---` exists, else whole text)
  - `stripHtmlComments(md: string): string`
  - `stripMentorBlocks(md: string): string` — removes a blockquote that starts with `> [!mentor]` and all directly following lines starting with `>`
  - `splitSections(body: string): Section[]` — ATX headings `#`–`######`, ignores headings inside fenced code blocks
  - `stripAnchors(heading: string): string` — removes trailing ` {#…}`

Scripts: `build` = `tsc -p .`, `test` = `vitest run`, `typecheck` = `tsc -p . --noEmit`, `prepare` = `npm run build`. tsconfig: `strict`, `module`/`moduleResolution` `NodeNext`, `target` `ES2022`, `outDir` `dist`, `rootDir` `src`.

- [ ] **Step 1: Write the failing tests**

```ts
test("parses front matter and keeps template comments out of values", () => {
  const d = parseDocument("---\ntype: project\nstart: 2023-03   # YYYY-MM\nend: present\n---\n# T\n");
  expect(d.valid).toBe(true);
  expect(d.frontMatter).toMatchObject({ type: "project", start: "2023-03", end: "present" });
  expect(d.body).toBe("# T\n");
});
test("CRLF, missing and invalid front matter", () => {
  expect(parseDocument("---\r\ntype: x\r\n---\r\nhi\r\n").body).toBe("hi\n");
  expect(parseDocument("# no fm").valid).toBe(false);
  expect(parseDocument("---\na: [\n---\nbody").frontMatter).toEqual({});
});
test("start: 2021 stays usable", () => {
  expect(parseDocument("---\nstart: 2021\n---\n").frontMatter.start).toBe(2021);
});
test("strips comments and mentor blocks", () => {
  expect(stripHtmlComments("a<!-- x\ny -->b")).toBe("ab");
  const md = "p1\n\n> [!mentor] M-20261201-01 · 建议 · 待处理 · A\n> 理由：x\n>\n> **回复**：y\n\np2\n> normal quote\n";
  expect(stripMentorBlocks(md)).toBe("p1\n\n\np2\n> normal quote\n");
});
test("sections ignore headings in code fences and strip anchors", () => {
  const s = splitSections("intro\n## A\none\n```\n## not\n```\n### 成果：快 {#r-fast}\ntwo\n");
  expect(s.map(x => [x.level, stripAnchors(x.heading)])).toEqual([[0, ""], [2, "A"], [3, "成果：快"]]);
  expect(s[1].text).toContain("## not");
});
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL (module not found).
- [ ] **Step 3: Implement** `src/core/markdown.ts` (use `yaml`'s `parse` with default core schema, so dates stay strings).
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS, no type errors.
- [ ] **Step 5: Commit** `feat: scaffold package and markdown parsing`

---

### Task 2: Privacy filter and Library (with test fixture)

**Files:**
- Create: `src/source/types.ts`, `src/core/privacy.ts`, `src/core/library.ts`, `test/helpers/dirSource.ts`, `test/fixtures/library/**`
- Test: `test/privacy.test.ts`, `test/library.test.ts`

**Interfaces:**
- Consumes: Task 1 functions.
- Produces:
  - `type Level = "public" | "full"`
  - `interface Source { list(prefix: string): Promise<string[]>; read(path: string): Promise<string> }` — paths are repo-relative with `/`
  - `class AuthError extends Error {}`, `class NotFoundError extends Error {}` (in `source/types.ts`)
  - `interface Doc { path: string; frontMatter: Record<string, unknown>; body: string; sections: Section[] }` — `body` already filtered; `frontMatter` without `sources`
  - `isVisible(frontMatter, valid: boolean, level: Level): boolean` — `full`: always; `public`: `valid && frontMatter.visibility === "public-ok"`
  - `filterBody(body: string, level: Level, visiblePaths: Set<string>, docPath: string): string` — order: (1) at `public`, remove `<!-- private…-->…<!-- /private -->` (non-greedy; unclosed opener removes to end); (2) remove mentor blocks; (3) remove all HTML comments; (4) at `public`, drop every line containing a Markdown link whose target resolves (relative to `docPath`, `#fragment` removed) to a `data/…md` path not in `visiblePaths`; (5) collapse 3+ blank lines to 2.
  - `class Library { constructor(source: Source, level: Level); readonly level: Level; docs(): Promise<Doc[]>; get(path: string): Promise<Doc | undefined> }` — `docs()` lists `data/`, keeps only `^data/.+\.md$`, reads with concurrency 8, two passes (visibility → filter), sorted by path. No caching here (the Source caches).
  - `dirSource(root: string): Source` (test helper, `node:fs`).

**Fixture** `test/fixtures/library/` (fictional, Chinese like bragbook's `examples/`):
- `data/profile.md` public-ok: `## 基本信息` with `- 姓名：林舟（Zhou Lin）`, `- 所在地: 杭州`, and `- 邮箱：zhou@example.com` wrapped in a private block; `## 职业定位` text; a mentor block.
- `data/experiences/alpha.md` public-ok, company `阿尔法软件`, title `初级工程师`, 2018-07 → 2020-12.
- `data/experiences/stealth.md` private, company `隐身公司`, 2021-02 → 2021-03.
- `data/experiences/galaxy-tech.md` public-ok, company `星河科技`, title `前端工程师`, 2021-07 → present; `## 主要项目` lists `- [设计系统建设](../projects/design-system.md)` and `- [秘密项目](../projects/secret.md)`.
- `data/projects/design-system.md` public-ok, experience `galaxy-tech`, role `核心开发`, 2023-03 → 2023-12, `tech: [React, TypeScript, Storybook]`, `## 一句话概述` = `为多条产品线建设统一的 React 组件库。`, a private block `客户为某银行`, template comments, a mentor block.
- `data/projects/secret.md` private, experience `galaxy-tech`, `tech: [Go, Kafka]`, body mentions `Kafka 消息总线`.
- `data/projects/side.md` visibility `ask`, experience `personal`, `tech: [Rust]`.
- `data/projects/broken.md` invalid YAML front matter, body `损坏的文件`.
- `data/achievements.md` public-ok: `公开成果\n<!-- private: 未闭合 -->\n秘密成果`.
- `data/education.md` public-ok with the 教育 table: `| 2014-09 ~ 2018-06 | 示例大学 | 软件工程 · 本科 |`.
- `data/timeline.md` public-ok table rows linking to all three experiences and both galaxy projects.
- `data/open-questions.md` private.
- `inbox/2026-01-10-x.md`, `memory/preferences.md`, `mentor/2026-01-11-a-review.md`, `.bragbook/config.md` (must never be returned).

- [ ] **Step 1: Write the failing tests**

```ts
const pub = new Library(dirSource(FIXTURE), "public");
const full = new Library(dirSource(FIXTURE), "full");
test("public sees only public-ok files under data/", async () => {
  const paths = (await pub.docs()).map(d => d.path);
  expect(paths).toContain("data/projects/design-system.md");
  for (const p of ["data/projects/secret.md", "data/projects/side.md", "data/projects/broken.md",
                   "data/experiences/stealth.md", "data/open-questions.md"]) expect(paths).not.toContain(p);
  expect(paths.every(p => p.startsWith("data/"))).toBe(true);
});
test("full sees all data files, never inbox/memory/mentor/.bragbook", async () => {
  const paths = (await full.docs()).map(d => d.path);
  expect(paths).toContain("data/projects/broken.md");
  expect(paths.some(p => /^(inbox|memory|mentor|\.bragbook)\//.test(p))).toBe(false);
});
test("private blocks removed at public, kept at full; mentor and comments always removed", async () => {
  const p = (await pub.get("data/projects/design-system.md"))!.body;
  const f = (await full.get("data/projects/design-system.md"))!.body;
  expect(p).not.toContain("某银行"); expect(f).toContain("某银行");
  for (const b of [p, f]) { expect(b).not.toContain("[!mentor]"); expect(b).not.toContain("<!--"); }
});
test("unclosed private block removes the rest at public", async () => {
  const b = (await pub.get("data/achievements.md"))!.body;
  expect(b).toContain("公开成果"); expect(b).not.toContain("秘密成果");
});
test("lines linking to invisible docs are removed at public only", async () => {
  expect((await pub.get("data/timeline.md"))!.body).not.toMatch(/secret|stealth|秘密/);
  expect((await pub.get("data/experiences/galaxy-tech.md"))!.body).not.toContain("秘密项目");
  expect((await full.get("data/experiences/galaxy-tech.md"))!.body).toContain("秘密项目");
});
test("sources is never returned", async () => {
  for (const d of await full.docs()) expect(d.frontMatter).not.toHaveProperty("sources");
});
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `types.ts`, `privacy.ts`, `library.ts`, `dirSource.ts`; resolve link targets with `path.posix`.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: privacy filtering and document library`

---

### Task 3: Timeline

**Files:**
- Create: `src/core/months.ts`, `src/core/timeline.ts`
- Test: `test/timeline.test.ts`

**Interfaces:**
- Consumes: `Doc`, `Level`.
- Produces:
  - `toMonth(v: unknown, now: Date): number | null` — `"YYYY-MM"` or number year (→ January) or `"present"` (→ month of `now`); index = `year*12 + month-1`; anything else `null`.
  - `fromMonth(i: number): string` → `"YYYY-MM"`.
  - `interface TimelineEntry { kind: "work" | "project" | "education" | "gap"; name: string; role?: string; company?: string; start: string; end: string; file?: string }` — `end` is `"present"` when the source says present.
  - `buildTimeline(docs: Doc[], level: Level, opts: { from?: string; to?: string; now: Date }): TimelineEntry[]`
    - work: `frontMatter.type === "experience"` → `name` = `company`, `role` = `title`.
    - project: `type === "project"` → `name`, `role`, `company` = company of the experience doc whose filename (no `.md`) equals `experience` and that is in `docs`; omitted otherwise (`personal` → `company: "personal"`).
    - education: rows of the table under `## 教育` in `data/education.md` whose first cell matches `YYYY-MM ~ YYYY-MM|present` → `name` = cell 2, `role` = cell 3.
    - gap (only when `level === "full"`): merge work intervals sorted by start; a gap is every run of ≥ 2 whole months with no work between the merged intervals, and after the last interval if it ended ≥ 2 months before `now` (then `end: "present"`). `name: "gap"`.
    - entries without a valid start are skipped; filter keeps entries overlapping `[from, to]`; sort by start descending, then kind order work, project, education, gap.

- [ ] **Step 1: Write the failing tests** (use `now = new Date("2026-11-15")`)

```ts
test("full: work, projects, education, and a 3-month gap", async () => {
  const t = buildTimeline(await full.docs(), "full", { now });
  expect(t.filter(e => e.kind === "gap")).toEqual([{ kind: "gap", name: "gap", start: "2021-04", end: "2021-06" }]);
  expect(t).toContainEqual(expect.objectContaining({ kind: "project", name: "设计系统建设", company: "星河科技" }));
  expect(t).toContainEqual(expect.objectContaining({ kind: "education", name: "示例大学", start: "2014-09" }));
  expect(t[0]).toMatchObject({ kind: "work", name: "星河科技", end: "present" });
});
test("public: no gaps, no private entries", async () => {
  const t = buildTimeline(await pub.docs(), "public", { now });
  expect(t.some(e => e.kind === "gap" || e.name === "隐身公司")).toBe(false);
});
test("range filter keeps overlaps", async () => {
  const t = buildTimeline(await full.docs(), "full", { from: "2020-06", to: "2021-03", now });
  // the 1-month hole in 2021-01 is not a gap; the 2021-04~06 gap starts after "to"
  expect(t.map(e => e.name).sort()).toEqual(["阿尔法软件", "隐身公司"].sort());
});
test("toMonth", () => {
  expect(toMonth(2021, now)).toBe(2021 * 12); expect(toMonth("present", now)).toBe(2026 * 12 + 10);
  expect(toMonth("soon", now)).toBeNull();
});
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `months.ts`, `timeline.ts`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: timeline with gaps`

---

### Task 4: list_projects, search, get_profile queries

**Files:**
- Create: `src/core/projects.ts`, `src/core/search.ts`, `src/core/profile.ts`
- Test: `test/queries.test.ts`

**Interfaces:**
- Consumes: `Doc`, `toMonth`/`fromMonth`, `stripAnchors`.
- Produces:
  - `interface ProjectSummary { name: string; company?: string; start?: string; end?: string; role?: string; tech: string[]; summary: string; file: string }` — `summary` = trimmed text of `## 一句话概述`; `company` resolved as in Task 3.
  - `listProjects(docs: Doc[], f: { company?: string; skill?: string; keyword?: string }): ProjectSummary[]` — all filters case-insensitive; `company` substring of company name or equals experience slug; `skill` equals an entry of `tech` or `tags`; `keyword` substring of name, summary, tags, or body. Sorted by start descending.
  - `interface SearchHit { file: string; section: string; snippet: string }`
  - `search(docs: Doc[], query: string, limit = 10): SearchHit[]` — terms = query split on whitespace; a section matches when it (heading + text, lowercased) contains every term; snippet = up to 60 chars each side of the first term, whitespace collapsed, `…` at cut ends; rank by total term occurrences desc, then path, then section order; `limit` clamped to 1..50; empty query → `[]`.
  - `interface Profile { file: string; basics: Record<string, string>; sections: Record<string, string> }`
  - `getProfile(docs: Doc[]): Profile | null` — from `data/profile.md`; basics from bullets `- key：value` or `- key: value` under `## 基本信息`; `sections` = each `##` heading → trimmed text (empty sections omitted).

- [ ] **Step 1: Write the failing tests**

```ts
test("projects filter by skill/company/keyword", async () => {
  expect(listProjects(await full.docs(), { skill: "kafka" }).map(p => p.file)).toEqual(["data/projects/secret.md"]);
  expect(listProjects(await pub.docs(), { skill: "kafka" })).toEqual([]);
  expect(listProjects(await pub.docs(), { company: "星河" })[0]).toMatchObject({
    name: "设计系统建设", company: "星河科技", tech: ["React", "TypeScript", "Storybook"],
    summary: "为多条产品线建设统一的 React 组件库。" });
});
test("search is filtered and CJK-aware", async () => {
  expect(search(await full.docs(), "Kafka 消息")[0].file).toBe("data/projects/secret.md");
  expect(search(await pub.docs(), "kafka")).toEqual([]);
  expect(search(await pub.docs(), "某银行")).toEqual([]);
  expect(search(await full.docs(), "")).toEqual([]);
});
test("profile basics accept both colons; private email hidden at public", async () => {
  const p = getProfile(await pub.docs())!;
  expect(p.basics).toMatchObject({ 姓名: "林舟（Zhou Lin）", 所在地: "杭州" });
  expect(p.basics).not.toHaveProperty("邮箱");
  expect(getProfile(await full.docs())!.basics.邮箱).toBe("zhou@example.com");
});
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** the three modules.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: project, search and profile queries`

---

### Task 5: MCP server with the five tools

**Files:**
- Create: `src/core/server.ts`, `src/version.ts`
- Test: `test/server.test.ts`

**Interfaces:**
- Consumes: `Library`, `buildTimeline`, `listProjects`, `search`, `getProfile`, `AuthError`, `NotFoundError`.
- Produces:
  - `createServer(library: Library, opts: { repo: string; now?: () => Date }): McpServer`
  - `normalizeDocPath(input: string): string | null` — `decodeURIComponent` (catch → null); reject `\`, NUL, leading `/`, any `..` or `.` segment; prepend `data/` if missing; must match `^data/[^]+\.md$` (case-sensitive).
  - Tool inputs (zod): `get_timeline {from?: /^\d{4}-\d{2}$/, to?: same}`, `list_projects {company?, skill?, keyword?: string}`, `search {query: string min 1, limit?: int 1..50}`, `get_document {path: string}`.
  - `get_document` result: `{ path, front_matter, markdown }`. Not found (bad path, invisible, missing) → `isError: true`, text exactly `Not found: <input>. Use get_timeline or list_projects to find document paths.`
  - `get_profile` with no visible profile → result `{ found: false }` (not an error).
  - Any `AuthError` → `isError: true`, text: `Not signed in to GitHub, or the sign-in has expired. Run \`npx bragbook-mcp setup\` in a terminal, then restart this MCP server.` Any other error from the source → `isError: true`, text `Could not read the library from GitHub: <message>`. The server never throws out of a handler.
  - Instructions (exact copy, `{level}` / `{repo}` substituted):
    `bragbook-mcp gives read-only access to a career record kept with bragbook (repository {repo}). Access level: {level}.{publicNote} Start with get_profile or get_timeline, use list_projects or search to find material, then get_document for details. Only state facts these tools return; do not invent numbers, technologies or results.` where `{publicNote}` = ` Only content the owner marked as public is visible.` at `public`, else empty.
  - Tool descriptions: one English sentence each, naming inputs and what is returned.

- [ ] **Step 1: Write the failing tests** (connect `Client` ↔ server over `InMemoryTransport.createLinkedPair()`)

```ts
test("exactly five read-only tools", async () => {
  const { tools } = await client.listTools();
  expect(tools.map(t => t.name).sort()).toEqual(["get_document", "get_profile", "get_timeline", "list_projects", "search"]);
  expect(tools.every(t => t.annotations?.readOnlyHint === true)).toBe(true);
});
test("instructions carry level and repo", () => {
  expect(client.getInstructions()).toContain("Access level: public. Only content the owner marked as public is visible.");
});
test.each(["data/../memory/preferences.md", "/etc/passwd", "data\\x.md", "%2e%2e/memory/preferences.md",
           "inbox/2026-01-10-x.md", "data/projects/secret.md", "data/nope.md"])("get_document %s → not found", async p => {
  const r = await client.callTool({ name: "get_document", arguments: { path: p } });
  expect(r.isError).toBe(true);
  expect((r.content as any)[0].text).toBe(`Not found: ${p}. Use get_timeline or list_projects to find document paths.`);
});
test("get_document accepts path without data/ prefix", async () => {
  const r = await client.callTool({ name: "get_document", arguments: { path: "projects/design-system.md" } });
  expect((r.structuredContent as any).path).toBe("data/projects/design-system.md");
});
test("auth failure becomes a setup hint, not a crash", async () => {
  const failing = { list: async () => { throw new AuthError("401"); }, read: async () => "" };
  // connect a second client to createServer(new Library(failing, "full"), {repo: "o/r"})
  const r = await c2.callTool({ name: "get_timeline", arguments: {} });
  expect(r.isError).toBe(true); expect((r.content as any)[0].text).toContain("npx bragbook-mcp setup");
});
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** `server.ts` (`new McpServer({name: "bragbook-mcp", version: VERSION}, {instructions})`, `registerTool`) and `version.ts`.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: mcp server with five read-only tools`

---

### Task 6: GitHubSource

**Files:**
- Create: `src/source/github.ts`, `test/helpers/fakeFetch.ts`
- Test: `test/github.test.ts`

**Interfaces:**
- Consumes: `Source`, `AuthError`, `NotFoundError`.
- Produces:
  - `class GitHubSource implements Source { constructor(o: { repo: string; token: () => Promise<string>; fetch?: typeof fetch; ttlMs?: number; now?: () => number }) }` (defaults: global `fetch`, `60_000`, `Date.now`)
  - `githubGet(fetchFn, token, url, accept?): Promise<Response>` exported for reuse by `auth/repos.ts`; maps 401 → `AuthError`, 404 → `NotFoundError`, other non-2xx → `Error("GitHub API <status>: <message>")`.
  - `fakeFetch(routes: Record<string, (req: Request) => Response | Promise<Response>>)` — key `"GET https://api.github.com/repos/o/r"`, records calls in `.calls`.
- Behaviour: `GET /repos/{repo}` once per process → `default_branch`; `GET /repos/{repo}/git/trees/{branch}?recursive=1` cached `ttlMs` → map path → blob sha (`type === "blob"`); `list(prefix)` = paths starting with prefix; `read(path)` = `GET /repos/{repo}/git/blobs/{sha}` with `Accept: application/vnd.github.raw`, cached by sha for the process lifetime; unknown path → `NotFoundError`. Token fetched via `token()` before each request.

- [ ] **Step 1: Write the failing tests**

```ts
test("lists via tree, reads blobs once per sha, refreshes tree after ttl", async () => {
  let t = 0; const f = fakeFetch({ /* repo, tree (data/a.md sha1, inbox/b.md sha2), blob sha1 → "A" */ });
  const s = new GitHubSource({ repo: "o/r", token: async () => "tok", fetch: f, now: () => t });
  expect(await s.list("data/")).toEqual(["data/a.md"]);
  expect(await s.read("data/a.md")).toBe("A"); await s.read("data/a.md");
  expect(f.calls.filter(c => c.includes("/git/blobs/")).length).toBe(1);
  t = 61_000; await s.list("data/");
  expect(f.calls.filter(c => c.includes("/git/trees/")).length).toBe(2);
  expect(f.lastRequest.headers.get("authorization")).toBe("Bearer tok");
  expect(f.lastRequest.headers.get("x-github-api-version")).toBe("2022-11-28");
});
test("401 → AuthError, 404 repo → NotFoundError", async () => { /* … */ });
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: read library from GitHub with caching`

---

### Task 7: Auth — config file, device flow, token resolution

**Files:**
- Create: `src/auth/config.ts`, `src/auth/device.ts`, `src/auth/resolve.ts`, `src/auth/repos.ts`
- Test: `test/auth.test.ts`

**Interfaces:**
- Consumes: `githubGet`, `AuthError`.
- Produces:
  - `interface SavedAuth { token: string; expires_at?: string; refresh_token?: string; refresh_expires_at?: string; login?: string }`
  - `interface Config { version: 1; repo?: string; level?: Level; auth?: SavedAuth }`
  - `configPath(env = process.env, platform = process.platform, home = os.homedir()): string`
  - `loadConfig(path?): Promise<Config | null>`, `saveConfig(c: Config, path?): Promise<void>` (modes per Global Constraints), `deleteConfig(path?): Promise<boolean>`
  - `CLIENT_ID` = `process.env.BRAGBOOK_GITHUB_CLIENT_ID ?? "Iv23lir5aXSCRkLZQdue"`
  - `requestDeviceCode(fetchFn, clientId): Promise<{ device_code; user_code; verification_uri; interval; expires_in }>`
  - `pollForToken(fetchFn, clientId, code, sleep = ms => new Promise(r => setTimeout(r, ms))): Promise<SavedAuth>` — POSTs JSON with `grant_type: "urn:ietf:params:oauth:grant-type:device_code"`, `Accept: application/json`; `authorization_pending` → wait `interval`; `slow_down` → `interval += 5`; `expired_token` / `access_denied` → throw `Error` with a friendly message; success → `expires_at` = now + `expires_in` (if present), same for refresh.
  - `refreshAuth(fetchFn, clientId, auth): Promise<SavedAuth>` — `grant_type: "refresh_token"`, **no client secret**; failure → `AuthError`.
  - `resolveToken(o: { config: Config | null; env; fetch; exec?: (cmd, args) => Promise<string>; save: (c: Config) => Promise<void>; now: () => number }): Promise<{ token: string; source: "saved" | "GITHUB_TOKEN" | "gh" }>` — order: saved (refresh when `expires_at` within 5 minutes, then `save`); `env.GITHUB_TOKEN`; `gh auth token` (3 s timeout, trimmed, ignore errors); none → `AuthError`.
  - `listReadableRepos(fetchFn, token): Promise<string[]>` — `GET /user/installations` then `GET /user/installations/{id}/repositories?per_page=100` (follow `Link: rel="next"`), returns `full_name`s.
  - `isBragbookRepo(fetchFn, token, repo): Promise<boolean>` — `GET /repos/{repo}/contents/.bragbook/config.md` 200 → true, 404 → false.

- [ ] **Step 1: Write the failing tests**

```ts
test("config written with 0600 under XDG_CONFIG_HOME", async () => {
  const p = configPath({ XDG_CONFIG_HOME: tmp }, "linux", "/home/x");
  expect(p).toBe(join(tmp, "bragbook-mcp", "config.json"));
  await saveConfig({ version: 1, repo: "o/r", level: "full" }, p);
  expect((await stat(p)).mode & 0o777).toBe(0o600);
  expect(await loadConfig(p)).toMatchObject({ repo: "o/r" });
});
test("device flow handles pending and slow_down", async () => {
  // token endpoint answers: authorization_pending, slow_down, then {access_token:"t", expires_in:28800, refresh_token:"r"}
  const waits: number[] = [];
  const a = await pollForToken(f, "cid", { device_code: "d", interval: 5 } as any, async ms => { waits.push(ms); });
  expect(a.token).toBe("t"); expect(waits).toEqual([5000, 10000]);
});
test("access_denied gives a clear error", async () => {
  await expect(pollForToken(denied, "cid", code, noSleep)).rejects.toThrow(/denied/i);
});
test("resolveToken order and refresh", async () => {
  expect((await resolveToken({ config: null, env: { GITHUB_TOKEN: "e" }, … })).source).toBe("GITHUB_TOKEN");
  expect((await resolveToken({ config: null, env: {}, exec: async () => "g\n", … })).token).toBe("g");
  await expect(resolveToken({ config: null, env: {}, exec: async () => { throw 0; }, … })).rejects.toBeInstanceOf(AuthError);
  // saved token expiring in 1 min → refresh called, save called with new token
});
test("refresh failure → AuthError (tools then show the setup hint)", async () => { /* … */ });
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** the four modules.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: github device-flow sign-in and token resolution`

---

### Task 8: CLI — serve, setup, status, logout

**Files:**
- Create: `src/cli.ts`, `src/cli/main.ts`, `src/cli/serve.ts`, `src/cli/setup.ts`, `src/cli/status.ts`, `src/cli/logout.ts`
- Test: `test/setup.test.ts`, `test/cli.test.ts`

**Interfaces:**
- Consumes: everything above.
- Produces:
  - `main(argv: string[], deps?: Partial<Deps>): Promise<number>` (exit code). Commands: none → serve; `setup`; `status`; `logout`; `--help`; `--version`. Options: `--repo <owner/name>`, `--level <public|full>` (override saved values; invalid → exit 2 with message).
  - `interface Io { print(s: string): void; ask(q: string): Promise<string>; openUrl(url: string): Promise<void>; isTTY: boolean }` — default `openUrl` spawns `open` (darwin), `cmd /c start ""` (win32), `xdg-open` (else), detached, errors ignored.
  - `serve`: repo = `--repo` ?? config.repo; level = `--level` ?? config.level ?? `"public"`. No repo → print to stderr `No repository configured. Run \`npx bragbook-mcp setup\`.` and still start the server with a source whose calls throw `AuthError` (so clients show the hint). Token via `resolveToken` on each request (cheap; refreshed tokens saved).
  - `setup(io, deps)` — not TTY → print `setup needs an interactive terminal` and exit 1. Steps and exact prompts:
    1. `requestDeviceCode`; print `Open https://github.com/login/device and enter the code: XXXX-XXXX`; `openUrl`; print `Waiting for you to approve in the browser…`; `pollForToken`; `GET /user` → print `Signed in as @<login>.`
    2. `listReadableRepos`; if empty → print `bragbook-mcp can't read any repository yet. Install the app on your library repository (choose "Only select repositories"):` + `https://github.com/apps/bragbook-mcp/installations/new`, `openUrl`, `ask("Press Enter when done (or type q to quit) ")`, repeat. Check `isBragbookRepo` for up to 30 repos; list bragbook repos first with ` (bragbook)`; one repo → `ask("Use <repo>? [Y/n] ")`; several → numbered list, `ask("Repository number: ")`, re-ask on invalid.
    3. `ask("Access level — 1) full: everything in data/, for your own assistants  2) public: only content marked public-ok. Choose 1 or 2: ")`, re-ask until 1 or 2 (no default).
    4. `saveConfig`; verify by loading the library once → print `Read <n> documents from <repo>.`
    5. Print `Add it to Claude Code:` / `  claude mcp add bragbook -- npx -y bragbook-mcp` and `Or add this to your MCP client config (Claude Desktop, Cursor, …):` + the JSON from design §7.1; plus `Config saved to <path>.`
  - `status`: prints `Signed in: @login (saved)` or token source, `Repository`, `Access level`, `Config: <path>`, then `GET /repos/{repo}` → `Repository is readable.` or the error; exit 0/1.
  - `logout`: `deleteConfig`; print `Signed out and removed <path>.` + `To revoke the app's access too, visit https://github.com/settings/apps/authorizations`.

- [ ] **Step 1: Write the failing tests** (fake `Io` with scripted answers, `fakeFetch`, temp config path)

```ts
test("setup: install prompt when no repos, bragbook repo first, config saved, snippets printed", async () => {
  // installations: first call [] → second call one installation with repos ["o/other", "o/cv"]; o/cv has .bragbook/config.md
  const io = fakeIo(["", "1", "1"]); // Enter after install, repo #1, level full
  expect(await setup(io, deps)).toBe(0);
  expect(io.opened).toEqual(["https://github.com/login/device", "https://github.com/apps/bragbook-mcp/installations/new"]);
  expect(io.out).toMatch(/1\) o\/cv \(bragbook\)/);
  expect(await loadConfig(cfg)).toMatchObject({ repo: "o/cv", level: "full", auth: { token: "t" } });
  expect(io.out).toContain("claude mcp add bragbook -- npx -y bragbook-mcp");
});
test("setup refuses non-TTY", async () => { expect(await setup(fakeIo([], { isTTY: false }), deps)).toBe(1); });
test("--level bogus → exit 2", async () => { expect(await main(["--level", "bogus"], deps)).toBe(2); });
test("--version prints package version", async () => { /* … */ });
```

- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement** CLI modules; `src/cli.ts` starts with `#!/usr/bin/env node` and calls `main(process.argv.slice(2)).then(code => { if (code !== 0) process.exitCode = code; })` (serve keeps running).
- [ ] **Step 4: Run** `npm test && npm run build && node dist/cli.js --help` — Expected: tests PASS; help lists `setup`, `status`, `logout`.
- [ ] **Step 5: Smoke test stdio:** `printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"t","version":"0"}}}' | node dist/cli.js --repo o/r` — Expected: one JSON-RPC result line on stdout containing `"bragbook-mcp"` and the instructions; nothing else on stdout.
- [ ] **Step 6: Commit** `feat: cli with guided setup, status and logout`

---

### Task 9: README, CI, design sync, release

**Files:**
- Create: `README.md`, `LICENSE` (MIT, holder `oluul`), `.github/workflows/ci.yml`
- Modify: `docs/design.md` (§6 `get_profile` output; gaps only at `full`; link-line rule; `sources` dropped; status line → "v1 local implemented; remote Worker planned")

**README sections (English):** what it is (one paragraph + "it doesn't think" line) · Quick start (`npx bragbook-mcp setup`, then the Claude Code line and JSON) · The five tools (table) · Access levels and what is always hidden · Why it reads GitHub instead of a local clone (sync, conflicts with web/mentor edits, nothing gained) · Other ways to sign in (`GITHUB_TOKEN` fine-grained read-only *Contents* on one repo; `gh auth token`) · Commands (`setup`, `status`, `logout`, `--repo`, `--level`) · Privacy & revoking (uninstall the app / github.com/settings/apps/authorizations; config file location) · Using your own GitHub App (`BRAGBOOK_GITHUB_CLIENT_ID`; required settings: Contents read-only, Metadata, device flow on, no webhook) · Remote use (claude.ai, ChatGPT): planned · License.

CI: on push/PR, Node 20 and 22: `npm ci`, `npm run typecheck`, `npm test`, `npm run build`, `npm pack --dry-run`.

- [ ] **Step 1:** Write README, LICENSE, ci.yml; update `docs/design.md`.
- [ ] **Step 2: Run** `npm ci && npm run typecheck && npm test && npm run build && npm pack --dry-run` — Expected: all pass; the tarball lists only `dist/**`, `package.json`, `README.md`, `LICENSE`.
- [ ] **Step 3: Commit** `docs: readme, ci and design updates` and push.
- [ ] **Step 4: Real-world check (owner's machine — this sandbox cannot reach GitHub's login or user endpoints):** `git clone` bragbook-mcp, `npm ci && npm run build`, `node dist/cli.js setup` against `oluul/cv`, then `node dist/cli.js status`, then add `node /path/dist/cli.js` to Claude Code and call each tool once at `full` and `public`. If token refresh fails after ~8 h, turn off "Expire user authorization tokens" in the app settings (code handles both).
- [ ] **Step 5: First publish (owner):** `npm login`, `npm publish --access public`. Then `npx -y bragbook-mcp --version` prints `0.1.0`.
