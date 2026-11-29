# Add bragbook-mcp to AI tools automatically — Design

Status: implemented (see docs/superpowers/plans/2026-11-29-client-install.md)
Date: 2026-11-29

## Intent

Adding an MCP server today means a different step for every AI tool: a CLI command for some, hand-editing a JSON file for others. For ordinary users that is the hardest part of using bragbook-mcp. The goal is to do it for them: `npx bragbook-mcp setup` ends with the server already added to every supported AI tool on the computer. We accept more code on our side to keep the user's side to one command.

## Goals / non-goals / anti-goals

**Goals**
- `setup` detects the supported AI tools that are installed, asks once, and adds bragbook-mcp to them.
- `npx bragbook-mcp install` / `uninstall` do the same later (new tool installed, second `public` entry, removal).
- **Adding a tool later is one command and needs no new sign-in.** Typical case: someone sets up with only Claude, and months later starts using Codex. Running `npx bragbook-mcp install` (or `setup` again) finds Codex, sees bragbook is already in Claude, and adds it to Codex only.
- One-click "Add to Cursor" and "Add to VS Code" buttons in the README.

**Supported tools (v1), added automatically:**
- Claude Code (CLI), Claude Desktop
- Codex — one entry covers the Codex CLI, the Codex desktop app and the Codex IDE extension, which all read `~/.codex/config.toml`
- Cursor, VS Code (GitHub Copilot), Windsurf, Kiro
- Gemini CLI, GitHub Copilot CLI

**Shown as copy-paste snippets in the README** (their config format is less certain or uses comments we can't safely rewrite): Zed, Cline, OpenCode, and any other MCP client.

**Non-goals**
- A graphical installer, a Claude Desktop extension bundle (`.mcpb`), browser-based setup.
- Automatic editing for Zed, Cline, OpenCode (README snippets instead). The client list is a table, so adding one later is small.

**Anti-goals**
- Breaking a user's config file, or touching any entry that isn't ours.
- Writing a token or any secret into an AI tool's config (the sign-in stays in bragbook-mcp's own config).
- Editing anything without telling the user what was changed and where.

## Approaches

| Approach | Trade-off |
|---|---|
| **A. setup installs into detected tools, plus `install` / `uninstall`** ✅ | One command for the user; we maintain an adapter per tool |
| B. One-click buttons only | Only covers tools with install links (Cursor, VS Code); setup is still a separate terminal step |
| C. A third-party MCP installer | Depends on an outside service and account; we can't fix it |

Chosen: **A, plus the B buttons for Cursor and VS Code** (the user's pick).

## Design

### User flow

At the end of `setup`, after the level is chosen and the config is saved:

```
Found these AI tools on this computer: Claude Code, Claude Desktop, Cursor
Add bragbook to them? [Y/n]
✓ Claude Code     added (claude mcp add -s user)
✓ Claude Desktop  added to ~/Library/Application Support/Claude/claude_desktop_config.json (backup saved) — restart Claude Desktop
✓ Cursor          added to ~/.cursor/mcp.json (backup saved) — restart Cursor
```

- Answering `n` (or no tool found) prints the manual snippets as today.
- A tool where adding fails is reported with the reason and its manual snippet; the others still proceed. setup still succeeds.

Commands:

```text
npx bragbook-mcp install [--level public] [--only claude-code,cursor] [--yes]
npx bragbook-mcp uninstall [--level public] [--only …] [--yes]
```

- Entry name: `bragbook` for the default; `bragbook-public` when `--level public` is given (its args include `--level public`).
- `install` shows every detected tool with its state and only asks about the ones without our entry:

  ```
  ✓ Claude Code   already added
  + Codex         found, not added yet
  Add bragbook to Codex? [Y/n]
  ✓ Codex         added (codex mcp add)
  ```
- `install` uses the saved sign-in and settings; it never signs in again. Without a saved setup it says to run `setup` first (the entry would work anyway via `GITHUB_TOKEN` / `gh`, so `--yes` still proceeds).
- Running `setup` again when a valid sign-in is saved asks "Signed in as @x. Keep this sign-in? [Y/n]" and skips the browser step on `Y`, then continues with repository, level and tools.
- Re-running `install` replaces our entry (idempotent), which also repairs it after a Node.js upgrade (see PATH below).
- `uninstall` removes only our entry. `logout` does not uninstall (prints a hint to run `uninstall`).
- `status` lists which tools have the entry, and for a detected tool without it prints: "Codex is installed but doesn't have bragbook yet. Run `npx bragbook-mcp install`." The README troubleshooting table gets the same line.

### Per tool

| Tool | Detect | Add / remove |
|---|---|---|
| Claude Code | `claude --version` succeeds | `claude mcp remove -s user <name>` (ignore "not found"), then `claude mcp add -s user <name> -- npx -y bragbook-mcp [--level public]` |
| Codex (CLI, desktop app, IDE extension) | `$CODEX_HOME` or `~/.codex` exists, or `codex --version` succeeds | edit `config.toml`: replace our `[mcp_servers.<name>]` table (and its sub-tables) or append it. File editing, not `codex mcp add`, because the desktop app alone doesn't install the `codex` command |
| VS Code | user settings dir exists (`~/Library/Application Support/Code/User`, `%APPDATA%\Code\User`, `~/.config/Code/User`) | edit `<dir>/mcp.json`, key `servers.<name>` = `{ "type": "stdio", "command", "args", "env" }` |
| Claude Desktop | config dir exists (`~/Library/Application Support/Claude`, `%APPDATA%\Claude`; Linux: `~/.config/Claude`) | edit `claude_desktop_config.json`, key `mcpServers.<name>` = `{ "command", "args", "env" }` |
| Cursor | `~/.cursor` exists | edit `~/.cursor/mcp.json`, key `mcpServers.<name>` |
| Windsurf | `~/.codeium/windsurf` exists | edit `~/.codeium/windsurf/mcp_config.json`, key `mcpServers.<name>` |
| Kiro | `~/.kiro` exists | edit `~/.kiro/settings/mcp.json`, key `mcpServers.<name>` |
| Gemini CLI | `~/.gemini` exists | edit `~/.gemini/settings.json`, key `mcpServers.<name>` |
| GitHub Copilot CLI | `$COPILOT_HOME` or `~/.copilot` exists | edit `mcp-config.json`, key `mcpServers.<name>` = `{ "type": "local", "command", "args", "env", "tools": ["*"] }` |

VS Code is edited as a file rather than via `code --add-mcp`, because the `code` command is often not on PATH and a file edit also gives us remove and "is it installed?".

### Editing config files safely

- Missing file → create it with just our entry.
- Parse with `JSON.parse`. If parsing fails (comments, trailing commas, broken file) → **do not touch it**; report "couldn't read <file>, add this manually:" plus the snippet.
- Before the first change in a run, copy the file to `<file>.bragbook-mcp.bak`.
- Change only our key; keep every other key and server as is. For Codex's TOML, our table is found by its header line `[mcp_servers.<name>]` (plus `[mcp_servers.<name>.…]` sub-tables) and replaced up to the next table header; every other line stays byte-for-byte. A file whose layout we can't recognise (e.g. our name used as an inline table) is reported and left alone. Write with 2-space indentation, atomically (temp file + rename), preserving the file's mode.

### PATH for desktop apps

Desktop apps (Claude Desktop, Codex desktop, Cursor, VS Code, Windsurf, Kiro) started from the Dock or Start menu often don't see the shell's PATH, so `npx` installed through nvm or Homebrew is "not found". For the file-based tools we therefore write:
- `command`: the absolute path of `npx` next to the Node.js running setup (`dirname(process.execPath)/npx`, `npx.cmd` on Windows), falling back to `"npx"` if it doesn't exist;
- `env.PATH`: that directory prepended to the platform's standard directories.

Claude Code runs from a terminal, so its entry uses plain `npx`; every file-based entry (including Codex, Gemini CLI and Copilot CLI, which are harmless to give an absolute path) uses the absolute path. If the user upgrades Node.js and the absolute path disappears, `npx bragbook-mcp install` fixes it; the troubleshooting section says so.

### README buttons

Badges under Quick start: "Add to Cursor" and "Add to VS Code", with a note that they replace step 4 only (sign-in via `setup` is still needed). GitHub doesn't render `cursor://` / `vscode:` links as clickable, so use their https redirect forms:
- Cursor: `https://cursor.com/install-mcp?name=bragbook&config=<base64 of {"command":"npx","args":["-y","bragbook-mcp"]}>`
- VS Code: `https://insiders.vscode.dev/redirect/mcp/install?name=bragbook&config=<url-encoded {"command":"npx","args":["-y","bragbook-mcp"]}>`

The builder verifies both URL forms against current Cursor / VS Code docs and that clicking them on GitHub opens the install prompt.

### Tests

Fake `exec` and a temporary home directory:
- Detection finds exactly the tools whose CLI or directory exists.
- JSON merge keeps other servers and keys; creates missing files; backup written once; invalid JSON is left byte-for-byte unchanged and reported.
- install twice → one entry; uninstall removes only ours; `bragbook-public` coexists with `bragbook`.
- Claude Code: the exact `claude` argument lists, including the remove-then-add order and `--level public`.
- Codex TOML: append to a file with other servers and comments; replace our table and its env sub-table; remove; leaves other tables untouched.
- Each JSON client writes its exact entry shape (Copilot CLI's `type`/`tools`, VS Code's `servers` key).
- PATH: absolute npx path + env.PATH for file-based tools, plain `npx` for Claude Code, fallback when the npx file is missing.
- setup: `Y` installs, `n` prints snippets, one tool failing doesn't stop the others.
- Later tool: config with saved sign-in, Claude Code already has the entry, Codex detected → `install` asks only about Codex, makes no sign-in request, adds Codex.
- setup again with a valid saved sign-in → no device-code request on `Y`.
- status: detected tool without our entry → the "Run `npx bragbook-mcp install`" hint.

## Left to the builder

Exact wording of prompts and messages, module layout (suggested `src/install/`), badge styling, the standard PATH directories per platform.

## Addendum: local diagnostics and a two-level README

Requested alongside this work.

### Diagnostics (local only)

Error reports must not leave the machine on their own: error messages can contain career data, and the README promises the server talks only to GitHub. So:

- **Error log:** errors from tools, `serve`, `setup`, `install` and uncaught exceptions are appended as JSON lines to `bragbook-mcp.log` next to the config file (`{time, version, where, name, message, status?}`). Tokens are redacted (`gh[opsu]_…`, `ghr_…`, `github_pat_…`, `Bearer …`); tool arguments and file contents are never logged. Rotated at 256 KB (one `.1` kept).
- **`npx bragbook-mcp doctor`:** prints a report to copy into an issue: bragbook-mcp / Node / OS versions, config present, sign-in source (never the token), repository and level, GitHub check (status of `GET /repos/{repo}` and remaining rate limit), AI tools found and whether bragbook is added (with the command each would run), last 20 log entries (redacted), and the issue link `https://github.com/oluul/bragbook-mcp/issues/new`.
- Opt-in remote reporting is a possible later addition, not part of this work.

### README

Two levels, plain language:
- **Simple use** (visible): what it is in two sentences; **Get started in two steps** (`npx bragbook-mcp setup`, then ask your assistant); what you can ask (table); a few tips; "Is my data safe?" in four bullets. Important points use GitHub callouts (`> [!TIP]`, `> [!IMPORTANT]`).
- **Advanced use** (each in a collapsed `<details>` block): access levels and privacy details, commands, adding to more tools / manual setup (incl. Zed, Cline, OpenCode), troubleshooting and `doctor`, other ways to sign in, where things are stored / revoking, using your own GitHub App, why it reads GitHub instead of a clone, remote use (planned), contributing.
