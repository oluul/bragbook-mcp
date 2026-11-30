# Add bragbook-mcp to AI tools automatically — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `npx bragbook-mcp setup` (and later `npx bragbook-mcp install`) adds bragbook-mcp to every supported AI tool found on the computer, safely, with no config file editing by the user; plus "Add to Cursor / VS Code" buttons in the README.

**Architecture:** A table of client adapters (`src/install/clients.ts`) over three small editors — JSON file, Codex TOML, and the Claude Code CLI — plus a launch-spec helper that writes absolute `npx` paths for desktop apps. An orchestrator (`src/install/index.ts`) drives detect → show state → ask → add/remove, used by `setup`, `install`, `uninstall` and `status`.

**Tech Stack:** existing (Node ≥ 20, TypeScript, vitest). No new dependencies.

**Spec:** `docs/superpowers/specs/2026-11-29-client-install-design.md`

## Global Constraints

- No new runtime dependencies (no TOML/JSONC library). Node built-ins only.
- Never write a token or secret into any AI tool's config.
- Only our entries are touched: `bragbook` (default) and `bragbook-public` (`--level public`). Every other key, server, line and comment stays as is.
- Unparseable / unrecognised config files are left byte-for-byte unchanged and reported with a manual snippet.
- Before changing an existing file: copy it to `<file>.bragbook-mcp.bak`; write atomically (temp + rename); keep the file's mode.
- Supported (automatic): Claude Code, Claude Desktop, Codex (CLI + desktop app + IDE extension via `~/.codex/config.toml`), Cursor, VS Code, Windsurf, Kiro, Gemini CLI, GitHub Copilot CLI. README snippets only: Zed, Cline, OpenCode.
- All copy in English; stdout rules unchanged (serve never prints).

## Review Focus

1. A config file with comments / trailing commas (JSONC) → untouched, reported, snippet printed. Test in Task 1.
2. A Codex `config.toml` with other servers, comments and our table followed by `[mcp_servers.bragbook.env]` → only our tables replaced. Test in Task 2.
3. Node installed via nvm (npx not on the GUI app's PATH) → desktop entries use the absolute npx path and `env.PATH`. Test in Task 1.
4. A user who later starts using Codex → `install` asks only about Codex, never signs in again. Test in Task 4.
5. One client failing (e.g. `claude` command errors) → others still added, setup still succeeds. Test in Task 4.

---

## File structure

```
src/install/launch.ts      entry names, args, launch spec (absolute npx + PATH)
src/install/jsonFile.ts    JSON config editing + shared safe-write helper
src/install/tomlFile.ts    Codex config.toml editing (text-level, our tables only)
src/install/clients.ts     the client table: detect / has / add / remove per tool
src/install/index.ts       orchestration: list state, ask, add/remove, report
src/diagnostics/log.ts     local error log (redacted, rotated)
src/cli/doctor.ts          diagnostic report
src/cli/install.ts         install / uninstall commands
src/cli/setup.ts           (modify) keep saved sign-in; tools step
src/cli/status.ts          (modify) per-tool state + hints
src/cli/main.ts, io.ts     (modify) commands, options, Deps additions
test/install-*.test.ts
```

---

### Task 1: Launch spec and JSON config editing

**Files:** Create `src/install/launch.ts`, `src/install/jsonFile.ts`; Test `test/install-files.test.ts`

**Interfaces — Produces:**
- `type ServerLevel = "full" | "public"` (re-use `Level`)
- `entryName(level: Level = "full"): "bragbook" | "bragbook-public"` — `"public"` → `bragbook-public`, else `bragbook`. (The default entry carries no `--level`, so it follows the saved level.)
- `serverArgs(level?: Level): string[]` → `["-y", "bragbook-mcp"]`, plus `["--level", "public"]` when `level === "public"`.
- `interface Launch { command: string; args: string[]; env?: Record<string, string> }`
- `terminalLaunch(level?): Launch` → `{ command: "npx", args: serverArgs(level) }`
- `desktopLaunch(level: Level | undefined, o: { execPath: string; platform: NodeJS.Platform; exists: (p: string) => boolean }): Launch` — npx = `join(dirname(execPath), platform === "win32" ? "npx.cmd" : "npx")`; if it exists → `command` = that path and `env.PATH` = `[dir, ...STANDARD[platform]].join(sep)` with `STANDARD.darwin = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"]`, `linux = ["/usr/local/bin", "/usr/bin", "/bin"]`, `win32 = ["C:\\Windows\\System32", "C:\\Windows"]`, `sep` `;` on win32 else `:`; else `terminalLaunch(level)`.
- `type EditStatus = "added" | "updated" | "removed" | "unchanged" | "absent" | "unreadable"`
- `interface EditResult { status: EditStatus; file: string; backup?: string; error?: string }`
- `safeWrite(file: string, text: string): Promise<string | undefined>` — creates parent dirs; if the file exists, copies it to `<file>.bragbook-mcp.bak` (returns that path) and keeps its mode; atomic temp+rename.
- `upsertJson(file: string, keyPath: string[], value: unknown): Promise<EditResult>` — missing file → create `{…keyPath: value}` ("added"); parse error → "unreadable" (no write); deep-equal existing → "unchanged" (no write, no backup); else set and write ("added" if key was absent, "updated" otherwise). Intermediate objects are created when missing; a non-object at an intermediate key → "unreadable".
- `removeJson(file, keyPath): Promise<EditResult>` — missing file/key → "absent"; parse error → "unreadable"; else delete and write ("removed").
- `hasJson(file, keyPath): Promise<boolean>`

- [ ] **Step 1: Write the failing tests**

```ts
test("upsertJson creates, keeps other servers, backs up, is idempotent", async () => {
  const f = join(tmp, "a", "mcp.json");
  expect((await upsertJson(f, ["mcpServers", "bragbook"], { command: "npx" })).status).toBe("added");
  await writeFile(f, JSON.stringify({ theme: "dark", mcpServers: { other: { command: "x" } } }));
  const r = await upsertJson(f, ["mcpServers", "bragbook"], { command: "npx" });
  expect(r).toMatchObject({ status: "added", backup: f + ".bragbook-mcp.bak" });
  expect(JSON.parse(await readFile(f, "utf8"))).toEqual({ theme: "dark", mcpServers: { other: { command: "x" }, bragbook: { command: "npx" } } });
  expect((await upsertJson(f, ["mcpServers", "bragbook"], { command: "npx" })).status).toBe("unchanged");
  expect((await upsertJson(f, ["mcpServers", "bragbook"], { command: "/x/npx" })).status).toBe("updated");
});
test("JSONC with comments is left byte-for-byte and reported", async () => {
  const text = '{\n  // my servers\n  "mcpServers": {},\n}\n';
  await writeFile(f, text);
  expect((await upsertJson(f, ["mcpServers", "bragbook"], {})).status).toBe("unreadable");
  expect(await readFile(f, "utf8")).toBe(text);
  expect(existsSync(f + ".bragbook-mcp.bak")).toBe(false);
});
test("removeJson removes only ours", async () => { /* other stays; second call → "absent" */ });
test("file mode is preserved", async () => { /* chmod 600 before, mode 600 after */ });
test("desktopLaunch uses absolute npx and PATH when npx sits next to node", () => {
  const l = desktopLaunch(undefined, { execPath: "/Users/u/.nvm/versions/node/v22/bin/node", platform: "darwin", exists: () => true });
  expect(l).toEqual({ command: "/Users/u/.nvm/versions/node/v22/bin/npx", args: ["-y", "bragbook-mcp"],
    env: { PATH: "/Users/u/.nvm/versions/node/v22/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin" } });
  expect(desktopLaunch("public", { execPath: "/n/node", platform: "linux", exists: () => false }))
    .toEqual({ command: "npx", args: ["-y", "bragbook-mcp", "--level", "public"] });
  expect(desktopLaunch(undefined, { execPath: "C:\\node\\node.exe", platform: "win32", exists: () => true }).command).toMatch(/npx\.cmd$/);
});
test("entry names", () => { expect(entryName()).toBe("bragbook"); expect(entryName("public")).toBe("bragbook-public"); });
```

- [ ] **Step 2: Run** `npx vitest run test/install-files.test.ts` — Expected: FAIL (modules missing).
- [ ] **Step 3: Implement** `launch.ts`, `jsonFile.ts` (use `path.join` with the platform-appropriate module: `path.win32` when `platform === "win32"` so tests are platform-independent).
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: launch spec and safe json config editing`

---

### Task 2: Codex config.toml editing

**Files:** Create `src/install/tomlFile.ts`; Test `test/install-toml.test.ts`

**Interfaces:**
- Consumes: `Launch`, `safeWrite`, `EditResult`.
- Produces:
  - `renderTomlServer(name: string, l: Launch): string` — exact text:
    ```
    [mcp_servers.<name>]
    command = <JSON.stringify(command)>
    args = [<JSON.stringify each, joined ", ">]
    ```
    plus, when `env` is set, a blank line and `[mcp_servers.<name>.env]` with `KEY = <JSON.stringify(value)>` lines.
  - `setTomlServer(text: string, name: string, l: Launch): string | null` — remove our tables (header `[mcp_servers.<name>]` or `[mcp_servers.<name>.<anything>]`, each up to the next line starting with `[`), then append `\n` + rendered block (ensuring exactly one blank line before it and a trailing newline). Returns `null` when our name is defined another way: a line matching `^\s*mcp_servers\.<name>\s*[.=]` or, inside a `[mcp_servers]` table, a line `^\s*<name>\s*=`.
  - `removeTomlServer(text, name): string | null` (null = unrecognised; unchanged text when absent)
  - `hasTomlServer(text, name): boolean`
  - `upsertToml(file, name, l): Promise<EditResult>`, `removeToml(file, name): Promise<EditResult>` — same statuses as Task 1 ("unchanged" when the resulting text equals the original).

- [ ] **Step 1: Write the failing tests**

```ts
const L = { command: "/n/npx", args: ["-y", "bragbook-mcp"], env: { PATH: "/n:/usr/bin" } };
test("append to a file with comments and other servers", () => {
  const before = '# my codex\nmodel = "o3"\n\n[mcp_servers.other]\ncommand = "x"\n';
  expect(setTomlServer(before, "bragbook", L)).toBe(before +
    '\n[mcp_servers.bragbook]\ncommand = "/n/npx"\nargs = ["-y", "bragbook-mcp"]\n\n[mcp_servers.bragbook.env]\nPATH = "/n:/usr/bin"\n');
});
test("replace our table and its env sub-table, keep what follows", () => {
  const before = '[mcp_servers.bragbook]\ncommand = "old"\n\n[mcp_servers.bragbook.env]\nPATH = "old"\n\n[mcp_servers.other]\ncommand = "x"\n';
  const after = setTomlServer(before, "bragbook", L)!;
  expect(after).toContain('[mcp_servers.other]\ncommand = "x"\n');
  expect(after.match(/\[mcp_servers\.bragbook\]/g)!.length).toBe(1);
  expect(after).not.toContain("old");
  expect(setTomlServer(after, "bragbook", L)).toBe(after);
});
test("bragbook-public is separate from bragbook", () => { /* set both, remove one, other stays */ });
test("unrecognised definitions → null", () => {
  expect(setTomlServer('mcp_servers.bragbook.command = "x"\n', "bragbook", L)).toBeNull();
  expect(setTomlServer('[mcp_servers]\nbragbook = { command = "x" }\n', "bragbook", L)).toBeNull();
});
test("remove and has", () => { /* removeTomlServer leaves other tables byte-for-byte */ });
test("upsertToml creates ~/.codex/config.toml when missing", async () => { /* status added */ });
```

- [ ] **Step 2: Run** `npx vitest run test/install-toml.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `tomlFile.ts`.
- [ ] **Step 4: Run** `npm test` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: codex config.toml editing`

---

### Task 3: Client adapters

**Files:** Create `src/install/clients.ts`; Test `test/install-clients.test.ts`

**Interfaces:**
- Consumes: Tasks 1–2.
- Produces:
  - `interface ClientEnv { home: string; platform: NodeJS.Platform; env: Record<string, string | undefined>; execPath: string; exists(p: string): boolean; run(cmd: string, args: string[]): Promise<string> }`
  - `type ClientId = "claude-code" | "claude-desktop" | "codex" | "cursor" | "vscode" | "windsurf" | "kiro" | "gemini" | "copilot-cli"`
  - `interface Outcome { ok: boolean; message: string; manual?: string }` — `message` e.g. `added to <file> (backup saved)`, `added (claude mcp add -s user)`, `already added`, `removed`, `not added`; `manual` = a ready-to-paste snippet when `ok` is false.
  - `interface Client { id: ClientId; name: string; restart?: string; detect(e): Promise<boolean>; has(e, level?): Promise<boolean>; add(e, level?): Promise<Outcome>; remove(e, level?): Promise<Outcome> }`
  - `CLIENTS: Client[]` in this order, with these exact names and rules:

| id | name | detect | config / action | entry |
|---|---|---|---|---|
| claude-code | Claude Code | `run("claude", ["--version"])` resolves | has: `run("claude", ["mcp", "get", name])` resolves; add: `run("claude", ["mcp", "remove", "-s", "user", name])` (errors ignored) then `run("claude", ["mcp", "add", "-s", "user", name, "--", "npx", ...serverArgs(level)])`; remove: the remove call | terminalLaunch |
| claude-desktop | Claude Desktop | dir exists: darwin `~/Library/Application Support/Claude`, win32 `%APPDATA%\Claude`, linux `~/.config/Claude` | `<dir>/claude_desktop_config.json`, `["mcpServers", name]`; restart "restart Claude Desktop" | desktopLaunch `{command,args,env}` |
| codex | Codex (CLI, app, IDE) | `env.CODEX_HOME` or `~/.codex` exists, or `run("codex", ["--version"])` resolves | `<CODEX_HOME or ~/.codex>/config.toml` via Task 2; restart "restart the Codex app if it's open" | desktopLaunch |
| cursor | Cursor | `~/.cursor` exists | `~/.cursor/mcp.json`, `["mcpServers", name]`; restart "restart Cursor" | desktopLaunch |
| vscode | VS Code | user dir exists: darwin `~/Library/Application Support/Code/User`, win32 `%APPDATA%\Code\User`, linux `~/.config/Code/User` | `<dir>/mcp.json`, `["servers", name]`; restart "reload VS Code" | `{ type: "stdio", ...desktopLaunch }` |
| windsurf | Windsurf | `~/.codeium/windsurf` exists | `~/.codeium/windsurf/mcp_config.json`, `["mcpServers", name]`; restart "restart Windsurf" | desktopLaunch |
| kiro | Kiro | `~/.kiro` exists | `~/.kiro/settings/mcp.json`, `["mcpServers", name]`; restart "restart Kiro" | desktopLaunch |
| gemini | Gemini CLI | `~/.gemini` exists | `~/.gemini/settings.json`, `["mcpServers", name]` | desktopLaunch |
| copilot-cli | GitHub Copilot CLI | `env.COPILOT_HOME` or `~/.copilot` exists | `<home>/mcp-config.json`, `["mcpServers", name]` | `{ type: "local", ...desktopLaunch, tools: ["*"] }` |

  `%APPDATA%` = `env.APPDATA ?? join(home, "AppData", "Roaming")`. "unreadable" → `ok: false`, message `couldn't read <file> (it may contain comments); add this manually:`, `manual` = the JSON/TOML snippet for that file. `unchanged` → `ok: true`, `already added`.

- [ ] **Step 1: Write the failing tests** (temp `home`, fake `run` that records calls and resolves/rejects per command)

```ts
test("detects exactly the tools present", async () => {
  mkdirp(home, ".cursor"); mkdirp(home, ".codex"); mkdirp(home, "Library/Application Support/Claude");
  const e = env({ platform: "darwin", run: fakeRun({ "claude --version": "2.0.0" }) });
  const found = []; for (const c of CLIENTS) if (await c.detect(e)) found.push(c.id);
  expect(found).toEqual(["claude-code", "claude-desktop", "codex", "cursor"]);
});
test("claude code: remove then add, with --level public for the public entry", async () => {
  const run = fakeRun({ "claude --version": "2" }); await CLIENTS[0].add(env({ run }), "public");
  expect(run.calls.slice(-2)).toEqual([
    ["claude", ["mcp", "remove", "-s", "user", "bragbook-public"]],
    ["claude", ["mcp", "add", "-s", "user", "bragbook-public", "--", "npx", "-y", "bragbook-mcp", "--level", "public"]]]);
});
test("claude code failure is reported with a manual command", async () => {
  const o = await byId("claude-code").add(env({ run: fakeRun({ "claude mcp add": new Error("boom") }) }));
  expect(o).toMatchObject({ ok: false }); expect(o.manual).toBe("claude mcp add -s user bragbook -- npx -y bragbook-mcp");
});
test.each([["cursor", ".cursor/mcp.json", ["mcpServers", "bragbook"]], ["windsurf", ".codeium/windsurf/mcp_config.json", ["mcpServers", "bragbook"]],
           ["kiro", ".kiro/settings/mcp.json", ["mcpServers", "bragbook"]], ["gemini", ".gemini/settings.json", ["mcpServers", "bragbook"]]])(
  "%s writes its file", async (id, rel, key) => { /* add → file has entry with absolute npx; has() true; remove() → gone */ });
test("vscode uses servers + type stdio; copilot cli uses type local + tools", async () => { /* exact entry objects */ });
test("codex writes config.toml under CODEX_HOME", async () => { /* add → hasTomlServer true */ });
test("claude desktop path on win32 uses APPDATA", async () => { /* env.APPDATA set → file under it */ });
```

- [ ] **Step 2: Run** `npx vitest run test/install-clients.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement** `clients.ts` (one generic `jsonClient(...)` factory for the six JSON tools).
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: adapters for nine ai tools`

---

### Task 4: install / uninstall / status

**Files:** Create `src/install/index.ts`, `src/cli/install.ts`; Modify `src/cli/io.ts` (Deps), `src/cli/main.ts`, `src/cli/status.ts`, `src/cli/logout.ts`; Test `test/install-flow.test.ts`

**Interfaces:**
- Consumes: `CLIENTS`, `ClientEnv`, `Deps`, `Io`.
- Produces:
  - `Deps` gains `home: string`, `platform: NodeJS.Platform`, `execPath: string`, `exists(p): boolean`, `clients?: Client[]` (tests inject); `clientEnv(deps): ClientEnv` (`run` = `deps.exec`).
  - `interface ToolState { client: Client; detected: boolean; installed: boolean }`
  - `toolStates(e: ClientEnv, clients: Client[], level?: Level): Promise<ToolState[]>`
  - `addToTools(deps, o: { level?: Level; only?: ClientId[]; yes?: boolean }): Promise<number>` — prints one line per detected tool (`✓ <name>   already added` / `+ <name>   found, not added yet`); none detected → print `No supported AI tools found.` + manual snippets (README link), return 0; nothing new → `bragbook is already added to every AI tool found.`, return 0; else ask `Add bragbook to <names joined ", ">? [Y/n] ` (skipped with `yes`); on yes run `add` for each new tool and print `✓ <name>  <message>[ — <restart>]` or `✗ <name>  <message>` + indented `manual`; on no print the manual snippets. Returns 0 even if some failed.
  - `removeFromTools(deps, o)` — removes from every tool that has the entry (after one confirmation unless `yes`); prints per tool.
  - CLI: `install` / `uninstall` commands; options `--only <ids comma-separated>` (unknown id → exit 2 listing valid ids), `--yes`, `--level public` (selects the `bragbook-public` entry). `install` with no saved config prints `Not set up yet. Run \`npx bragbook-mcp setup\` first.` and returns 1 unless `--yes`.
  - `status` appends `AI tools:` with one line per detected tool (`bragbook added` / `not added`) and, for any not added: `Run \`npx bragbook-mcp install\` to add bragbook to <names>.`
  - `logout` adds: `bragbook is still listed in your AI tools; run \`npx bragbook-mcp uninstall\` to remove it.` when any tool has it.

- [ ] **Step 1: Write the failing tests** (fake clients built with an in-memory `installed` set, `fakeIo`)

```ts
test("later tool: asks only about Codex and never signs in", async () => {
  const { deps, io, fetch } = withClients({ "claude-code": { detected: true, installed: true }, codex: { detected: true, installed: false } });
  await saveConfig({ version: 1, repo: "o/cv", level: "full", auth: { token: "t" } }, deps.configPath);
  io.answers(["y"]);
  expect(await main(["install"], deps)).toBe(0);
  expect(io.out).toMatch(/✓ Claude Code\s+already added/);
  expect(io.asked).toEqual(["Add bragbook to Codex (CLI, app, IDE)? [Y/n] "]);
  expect(installed("codex")).toBe(true);
  expect(fetch.calls.some((c) => c.includes("login"))).toBe(false);
});
test("one tool failing doesn't stop the others", async () => { /* claude-code add → ok:false; cursor still added; exit 0; ✗ line + manual */ });
test("nothing new → no question", async () => { /* all installed → message, asked = [] */ });
test("--only and --yes", async () => { /* only cursor touched, no question */ });
test("--only bogus → exit 2", async () => {});
test("install before setup → exit 1 with hint", async () => {});
test("uninstall removes ours from tools that have it", async () => {});
test("status lists tools and hints at install", async () => { /* "Run `npx bragbook-mcp install` to add bragbook to Codex (CLI, app, IDE)." */ });
```

- [ ] **Step 2: Run** `npx vitest run test/install-flow.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.** Default deps: `home: os.homedir()`, `platform: process.platform`, `execPath: process.execPath`, `exists: fs.existsSync`.
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS (existing CLI tests updated only where status/logout output gained lines).
- [ ] **Step 5: Commit** `feat: install and uninstall commands`

---

### Task 5: setup integration

**Files:** Modify `src/cli/setup.ts`; Test `test/cli.test.ts` (extend)

**Interfaces:** Consumes `addToTools`, `loadConfig`. Produces the new setup flow:
1. If a saved config has `auth.token` and `GET /user` succeeds with it → ask `Signed in as @<login>. Keep this sign-in? [Y/n] `; `Y` skips the device flow (refreshing first via `resolveToken` if expiring). Otherwise the device flow as today.
2. Repository and level as today.
3. Save; verify read (as today).
4. `addToTools(deps, { level: undefined })` (default entry). Afterwards print the manual snippets section only if no tool was added or found, under `Other AI tools:` with the README link `https://github.com/oluul/bragbook-mcp#add-it-to-other-ai-tools`.

- [ ] **Step 1: Write the failing tests**

```ts
test("setup with a saved valid sign-in skips the browser on Y", async () => { /* answers ["", "1", "1", "y"]; no POST to /login/device/code */ });
test("setup ends by adding to detected tools", async () => { /* fake clients: cursor detected → added; io.out has "✓ Cursor" */ });
test("setup with no tools found prints the manual snippets", async () => { /* contains "claude mcp add -s user bragbook -- npx -y bragbook-mcp" */ });
```
(Update the existing setup tests' scripted answers for the new final question.)

- [ ] **Step 2: Run** `npx vitest run test/cli.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run typecheck && npm run build` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: setup adds bragbook to detected ai tools`

---

### Task 6: Local diagnostics (error log + doctor)

**Files:** Create `src/diagnostics/log.ts`, `src/cli/doctor.ts`; Modify `src/core/server.ts` (error hook), `src/cli/serve.ts`, `src/cli/setup.ts`, `src/install/index.ts`, `src/cli.ts`, `src/cli/main.ts`; Test `test/diagnostics.test.ts`

**Interfaces — Produces:**
- `logPath(configPath: string): string` → `join(dirname(configPath), "bragbook-mcp.log")`
- `redact(s: string): string` — replaces `/\b(gh[opsu]_[A-Za-z0-9]{20,}|ghr_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g` and `/Bearer\s+\S+/g` with `[redacted]`
- `logError(file: string, where: string, err: unknown, now = new Date()): Promise<void>` — appends `{"time","version","where","name","message","status"?}` (message redacted, ≤ 500 chars); rotates to `<file>.1` when the file exceeds 256 KB; never throws.
- `readRecentErrors(file: string, n = 20): Promise<Record<string, unknown>[]>`
- `createServer(library, { repo, now?, onError?: (tool: string, err: unknown) => void })` — `guarded` calls `onError(toolName, e)` before returning the error result. `serve` passes `logError(logPath(...), "tool:" + name, e)`.
- `doctor(deps): Promise<number>` — prints sections `bragbook-mcp <version>`, `Node <v> on <platform> <arch>`, `Config: <path> (found|missing)`, `Sign-in: saved @login | GITHUB_TOKEN | gh | none`, `Repository: <repo> (<level>)`, `GitHub: reachable (rate limit <n> left) | <error>`, `AI tools:` lines (`<name>: added | not added | not found`), `Recent errors:` (or `none`), then `If you need help, open an issue and paste this report (it contains no tokens): https://github.com/oluul/bragbook-mcp/issues/new`. Exit 0.
- `setup` / `install` failures and the `cli.ts` catch-all also call `logError`.

- [ ] **Step 1: Write the failing tests**

```ts
test("redact hides tokens", () => {
  expect(redact("bad ghu_" + "a".repeat(36) + " and Bearer abc.def")).toBe("bad [redacted] and [redacted]");
});
test("logError appends JSON lines, redacts, never throws, rotates", async () => {
  await logError(f, "tool:search", Object.assign(new Error("GitHub API 500: ghs_" + "b".repeat(36)), { status: 500 }));
  const [e] = await readRecentErrors(f);
  expect(e).toMatchObject({ where: "tool:search", name: "Error", message: "GitHub API 500: [redacted]" });
  await expect(logError("/nonexistent/dir/x.log", "w", new Error("x"))).resolves.toBeUndefined();
  // write > 256 KB → `${f}.1` exists and f is small again
});
test("server reports tool errors to onError without the arguments", async () => { /* failing source; onError called with ("search", err) */ });
test("doctor prints a report without the token", async () => {
  // saved config with auth.token "ghu_secret…", fake fetch for /repos/o/cv with x-ratelimit-remaining: 4999, one logged error
  expect(io.out).toContain("Sign-in: saved @me"); expect(io.out).toContain("GitHub: reachable (rate limit 4999 left)");
  expect(io.out).not.toContain("ghu_secret"); expect(io.out).toContain("https://github.com/oluul/bragbook-mcp/issues/new");
});
```

- [ ] **Step 2: Run** `npx vitest run test/diagnostics.test.ts` — Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npm run typecheck` — Expected: PASS.
- [ ] **Step 5: Commit** `feat: local error log and doctor report`

---

### Task 7: README (two levels), buttons, snippets

Structure per the spec addendum: **Simple use** visible (what it is; *Get started in two steps*; what you can ask; tips; *Is my data safe?*), with `> [!TIP]` / `> [!IMPORTANT]` callouts for the key points (run setup once; it only reads; use `public` for anything you share); **Advanced use** as collapsed `<details>` sections. The buttons go in *Get started*, step 2 alternatives. Content below goes into the matching sections.


**Files:** Modify `README.md`, `docs/superpowers/specs/2026-11-29-client-install-design.md` (status line)

- Quick start step 4 becomes: "setup finds the AI tools on your computer and adds bragbook to them" + the list of nine tools; later tools: `npx bragbook-mcp install`.
- Buttons right under Quick start (shields.io badges): **Add to Cursor** → `https://cursor.com/en/install-mcp?name=bragbook&config=<base64 of JSON.stringify({command:"npx",args:["-y","bragbook-mcp"]})>`; **Add to VS Code** → `https://insiders.vscode.dev/redirect/mcp/install?name=bragbook&config=<encodeURIComponent of JSON.stringify({command:"npx",args:["-y","bragbook-mcp"]})>`. Before committing, check both URL forms against the current Cursor install-links doc and the VS Code MCP docs (fetch the pages); add the note "the buttons only add the server — sign in first with `npx bragbook-mcp setup`".
- New section `## Add it to other AI tools` (anchor used by setup) with snippets for Zed (`context_servers` in `~/.config/zed/settings.json`), Cline (MCP Servers → Configure → `cline_mcp_settings.json`, `mcpServers`), OpenCode (`opencode.json` → `mcp` → `{ "type": "local", "command": ["npx", "-y", "bragbook-mcp"] }`) and a generic JSON — verify each format against that tool's current docs.
- Commands block gains `install` / `uninstall` with `--only` (list the ids) and `--yes`, and `doctor`.
- Troubleshooting (mention `npx bragbook-mcp doctor` first): "A tool I installed later doesn't have bragbook → `npx bragbook-mcp install`"; "After upgrading Node.js the server fails in a desktop app → `npx bragbook-mcp install`"; "`couldn't read …` → add the printed snippet by hand".
- Replace the per-tool manual table with a short "Manual setup" fallback.

- [ ] **Step 1:** Write the README changes.
- [ ] **Step 2: Run** `npm ci && npm run typecheck && npm test && npm run build && npm pack --dry-run` — Expected: all pass.
- [ ] **Step 3: Commit** `docs: automatic tool setup, install buttons and manual snippets` and push.
- [ ] **Step 4 (owner):** on the Mac, `npm run build && node dist/cli.js install` — check each found tool, open Claude Desktop / Codex app / Cursor and confirm bragbook is listed and connects.
