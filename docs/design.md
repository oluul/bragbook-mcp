# bragbook-mcp — Design

Status: v1 local server implemented (see `docs/superpowers/plans/2026-11-29-bragbook-mcp-local.md`); remote Worker planned
Date: 2026-11-29

## 1. Purpose

[bragbook](https://github.com/oluul/bragbook) keeps a person's career record as Markdown in a private Git repository. bragbook-mcp is a small, **read-only** [Model Context Protocol](https://modelcontextprotocol.io) server that lets external AI agents (Claude, ChatGPT, coding agents, résumé tools) query that record in a structured, privacy-filtered way — instead of copying files around or relying on an agent's scattered memory.

It does not think. It finds, filters and formats data; the connected AI does the understanding and summarising.

## 2. Goals / non-goals / anti-goals

**Goals**
- Five read-only tools that cover "who am I", "what was I doing in a period", "which projects match X", full-text search, and reading one document.
- Two ways to run the same code, **neither requires cloning anything**: **local** via `npx` (stdio) and **remote** as a self-hosted Cloudflare Worker (Streamable HTTP). Both read the private repository straight from GitHub, so data is always current and there is nothing to sync.
- Privacy by default: unless a link is explicitly set to `full`, only content marked `public-ok` is returned and private blocks are removed.
- Small, dependency-light, easy to self-host, MIT-licensed.

**Non-goals (v1)**
- Writing data (recording stays in bragbook's confirm-before-save flow).
- A hosted multi-user service; a web UI for creating links (see §9, later).
- Any LLM inside the server.

**Anti-goals**
- Leaking content that is not `public-ok` through a `public` link — including via search snippets, file names or error messages.
- Exposing anything outside `data/` (`inbox/`, `memory/`, `mentor/`, config, rules).
- Becoming a framework: every feature must map to one of the five tools.

## 3. Approaches considered

| Approach | Trade-off |
|---|---|
| Use GitHub's own remote MCP / AI GitHub connectors | Zero code, but agents see raw files including private blocks, no structured data, inconsistent support for private repos |
| **Own read-only server, local + self-hosted Worker** ✅ | Small amount of code; structured tools, privacy filtering, revocable links; each user hosts their own |
| Public multi-tenant service | Most convenient for others, but the operator becomes custodian of everyone's career data |

## 4. Architecture

```
            ┌──────────── core (pure TypeScript) ────────────┐
            │ parse front matter · build timeline · search    │
            │ privacy filter · tool definitions & handlers    │
            └───────────────▲───────────────────▲────────────┘
                            │ Source interface   │
                     GitHubSource (REST API) — used by both
          local: `npx bragbook-mcp`          remote: Cloudflare Worker
          transport: stdio                   transport: Streamable HTTP
```

- **Language**: TypeScript. Node ≥ 20 for local; Cloudflare Workers for remote. Use the official MCP TypeScript SDK for both transports.
- **Source interface**: `list(prefix) → paths`, `read(path) → text`. Everything else is in core and is tested once.
- **Reads**: GitHub REST API. Git Trees API lists `data/`; file contents are fetched per call and cached briefly (~60 s, in memory locally / Cache API on the Worker) so the record stays fresh.
- **Local auth**: no token to copy — see §7.1. The remote Worker uses a fine-grained token stored as a secret (v1).
- **No local clone of the data repository** is supported or recommended: a clone has to be kept in sync, can conflict with edits made elsewhere (web sessions, a mentor), and adds nothing over reading GitHub directly. The README explains this.
- **Distribution**: published to npm as `bragbook-mcp` so `npx -y bragbook-mcp` works with no install step.

## 5. Access levels and privacy

Each local config / remote link has one level:

| Level | Returns |
|---|---|
| `public` (default) | Only files whose front matter has `visibility: public-ok`; `<!-- private … -->…<!-- /private -->` blocks removed |
| `full` | All files under `data/`; private blocks kept |

Always, at every level:
- Only `data/**/*.md` is readable. Paths are normalised; anything outside `data/` or containing `..` is rejected with a generic "not found".
- Mentor comment blocks (`> [!mentor] …`) and HTML comments (template guidance) are removed.
- Files not visible at the current level behave as if they do not exist (no "forbidden" errors that reveal their existence).
- Search runs on the already-filtered text, so snippets can never contain removed content.
- The `sources` front-matter field (inbox file names) is never returned.
- At `public`, any line that links to a `data/` document that is not visible is removed, so index files such as `timeline.md` or an experience's project list don't leak the names of private documents.

## 6. Tools

All tools are read-only and return JSON as `structuredContent`, plus the same JSON as text for clients that only read text.

| Tool | Input | Output |
|---|---|---|
| `get_profile` | — | `{found, file, basics, sections}` from `data/profile.md`: `basics` are the `- key：value` bullets under 基本信息, `sections` each `##` section's text (bragbook profiles are free text, so no fixed fields) |
| `get_timeline` | `from?`, `to?` (`YYYY-MM`) | `{entries}`: `{kind: work\|project\|education\|gap, name, role?, company?, start, end?, file?}` overlapping the range, most recent first; gaps ≥ 2 months without work are computed **at `full` only** (at `public`, a hidden job would look like a gap) |
| `list_projects` | `company?`, `skill?`, `keyword?` | `{projects}`: `{name, company?, start?, end?, role?, tech[], summary, file}` for matching projects |
| `search` | `query`, `limit?` (default 10, max 50) | `{results}`: `{file, section, snippet}` for sections containing every word of the query (case-insensitive substring, works for CJK) |
| `get_document` | `path` (e.g. `data/projects/x.md`) | `{path, front_matter, markdown}` filtered by level |

Data comes from front matter (`company`, `title`, `start`, `end`, `role`, `tech`, `visibility`, …) and the fixed section headings defined by bragbook's templates; `present` is treated as the current month.

**Server instructions** (sent on connect): what this server is, the current access level, and a short usage hint — "start with `get_timeline` or `list_projects`, then `get_document` for details; do not invent facts not returned by the tools".

## 7. Running it

### 7.1 Local, via npx — guided setup, no token to copy

```bash
npx bragbook-mcp setup
```

1. **Sign in with GitHub** using the OAuth *device flow*: the command shows a short code and opens `github.com/login/device`; the user approves in the browser. The client ID of the **[bragbook-mcp GitHub App](https://github.com/apps/bragbook-mcp)** (`Iv23lir5aXSCRkLZQdue`) is public and built into the package (device flow needs no client secret).
2. **Pick the repository.** The GitHub App only has read-only *Contents* + *Metadata* permission, and only on repositories where the user installed it. If none is available yet, setup opens the app's install page (`github.com/apps/bragbook-mcp/installations/new`) so the user selects their library repository, then checks again. Repositories that look like a bragbook library (contain `.bragbook/config.md`) are listed first.
3. **Choose the access level** (`full` for your own assistants, `public` for anything else).
4. **Save** `{repo, level, token, refresh_token}` to `~/.config/bragbook-mcp/config.json` (file mode 600; no native keychain dependency). Tokens are refreshed automatically.
5. **Print ready-to-paste config** for Claude Desktop / Cursor (JSON) and the one-line command for Claude Code (`claude mcp add bragbook -- npx -y bragbook-mcp`).

After setup the MCP entry has no secrets at all:

```json
{ "mcpServers": { "bragbook": { "command": "npx", "args": ["-y", "bragbook-mcp"] } } }
```

Other commands: `npx bragbook-mcp status` (who is signed in, which repo, which level), `npx bragbook-mcp logout`. Options `--repo` / `--level` override the saved values (e.g. a second entry with `--level public`).

**Fallbacks**, tried in this order when there is no saved sign-in:
1. `GITHUB_TOKEN` environment variable (a fine-grained, read-only token on one repository) — for locked-down machines or CI.
2. `gh auth token` if the GitHub CLI is installed and signed in.
If none works, the server starts but every tool returns a clear message: "run `npx bragbook-mcp setup`".

**Remote** (claude.ai, ChatGPT, mobile): deploy the Worker to your own Cloudflare account, store a fine-grained GitHub token (read-only *Contents* on the one repository) and a link table as secrets, then add `https://<your-worker>/mcp/<secret>` as a remote MCP / connector. Each secret is a long random string mapped to `{repo, level}`; delete it to revoke.

## 8. bragbook-side changes (separate PR in bragbook)

- A short routing note in the user README, `AGENTS.md` and a new `llms.txt`: agents maintaining the library follow `CLAUDE.md`; agents that only want to read career data should use the owner's bragbook-mcp link; humans read `data/` on GitHub. This is advice, not protection — real protection is giving third parties only an MCP link, never repository access.
- A README section linking to bragbook-mcp with the two setup snippets.

## 9. Later (not v1)

- Remote Worker: use the GitHub App too, instead of a personal token (no expiry, repo picker at install time).
- A minimal owner-only page to create / revoke links.
- OAuth for remote MCP clients that support it.

## 10. Decisions made by the author of this design (please review)

- **Local sign-in uses a public GitHub App + device flow** (owned by the project maintainer; read-only *Contents* on repositories the user chooses). Tokens never leave the user's machine; there is no server in between. Self-hosters can point to their own app with `BRAGBOOK_GITHUB_CLIENT_ID`.
- **Remote Worker uses a fine-grained token in v1**: a Worker needs server-side credentials; a GitHub App private key would add setup. The cost is renewing the token when it expires.
- **No `--dir` / local clone mode**, by design (§4).
- **No web UI in v1**: remote links are configured as a Worker secret; a page to sign in and manage links is in §9.
- **`ask` counts as not public** at the `public` level.
- **Timeline is built from front matter**, not by parsing `data/timeline.md`, so it stays correct even if the table is out of date.

## 11. Left to the implementer

- Exact text renderings, internal module layout, test framework choice.
- Cache durations and GitHub API pagination details.
