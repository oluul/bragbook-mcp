# bragbook-mcp — Design

Status: draft for review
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
          (optional FsSource via --dir for people who already have a clone)
```

- **Language**: TypeScript. Node ≥ 20 for local; Cloudflare Workers for remote. Use the official MCP TypeScript SDK for both transports.
- **Source interface**: `list(prefix) → paths`, `read(path) → text`. Everything else is in core and is tested once.
- **Reads**: GitHub REST API. Git Trees API lists `data/`; file contents are fetched per call and cached briefly (~60 s, in memory locally / Cache API on the Worker) so the record stays fresh.
- **Token**: a fine-grained token with read-only *Contents* on the one repository. Locally it comes from `GITHUB_TOKEN`, or from `gh auth token` if the GitHub CLI is logged in; on the Worker it is a secret.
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

## 6. Tools

All tools are read-only and return JSON (`structuredContent`) plus a short text rendering.

| Tool | Input | Output |
|---|---|---|
| `get_profile` | — | `{name, name_en, headline, location, contact[], looking_for}` from `data/profile.md` (contact only at `full`, unless marked `public-ok`) |
| `get_timeline` | `from?`, `to?` (`YYYY-MM`) | Ordered list of `{kind: work\|project\|education\|gap, name, role?, start, end, file?}` overlapping the range; gaps ≥ 2 months between work entries are computed |
| `list_projects` | `company?`, `skill?`, `keyword?` | `{name, company, start, end, role, tech[], summary, file}` for matching projects |
| `search` | `query`, `limit?` (default 10) | `{file, section, snippet}` matches, case-insensitive, CJK-aware substring search |
| `get_document` | `path` (e.g. `data/projects/x.md`) | `{path, front_matter, markdown}` filtered by level |

Data comes from front matter (`company`, `title`, `start`, `end`, `role`, `tech`, `visibility`, …) and the fixed section headings defined by bragbook's templates; `present` is treated as the current month.

**Server instructions** (sent on connect): what this server is, the current access level, and a short usage hint — "start with `get_timeline` or `list_projects`, then `get_document` for details; do not invent facts not returned by the tools".

## 7. Running it

**Local** (Claude Desktop, Claude Code, Cursor, Codex …), no clone needed:

```json
{
  "mcpServers": {
    "bragbook": {
      "command": "npx",
      "args": ["-y", "bragbook-mcp", "--repo", "<owner>/<repo>", "--level", "full"],
      "env": { "GITHUB_TOKEN": "<fine-grained read-only token>" }
    }
  }
}
```

People who already keep a clone can use `--dir /path/to/library` instead of `--repo`.

**Remote** (claude.ai, ChatGPT, mobile): deploy the Worker to your own Cloudflare account, store a fine-grained GitHub token (read-only *Contents* on the one repository) and a link table as secrets, then add `https://<your-worker>/mcp/<secret>` as a remote MCP / connector. Each secret is a long random string mapped to `{repo, level}`; delete it to revoke.

## 8. bragbook-side changes (separate PR in bragbook)

- A short routing note in the user README, `AGENTS.md` and a new `llms.txt`: agents maintaining the library follow `CLAUDE.md`; agents that only want to read career data should use the owner's bragbook-mcp link; humans read `data/` on GitHub. This is advice, not protection — real protection is giving third parties only an MCP link, never repository access.
- A README section linking to bragbook-mcp with the two setup snippets.

## 9. Later (not v1)

- A GitHub App instead of a personal token (no expiry, repo picker at install time).
- A minimal owner-only page to create / revoke links.
- OAuth for remote MCP clients that support it.

## 10. Decisions made by the author of this design (please review)

- **Fine-grained token instead of a GitHub App for v1**: far less setup for a single self-hosting user; the cost is renewing the token when it expires.
- **No web UI in v1**: links are configured as a Worker secret; the "log in and pick a repo" flow moves to §9.
- **`ask` counts as not public** at the `public` level.
- **Timeline is built from front matter**, not by parsing `data/timeline.md`, so it stays correct even if the table is out of date.

## 11. Left to the implementer

- Exact text renderings, internal module layout, test framework choice.
- Cache durations and GitHub API pagination details.
