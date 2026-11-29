# bragbook-mcp

A small, **read-only** [MCP](https://modelcontextprotocol.io) server for a [bragbook](https://github.com/oluul/bragbook) career library. It lets AI assistants (Claude, Cursor, Codex, résumé tools) look up your experience, projects and results in a structured, privacy-filtered way, so you don't have to paste files into chats.

It doesn't think. It finds, filters and formats your data; the assistant you connect does the writing.

## Quick start

You need Node.js 20 or later and a bragbook library on GitHub.

```bash
npx bragbook-mcp setup
```

Setup walks you through it:

1. **Sign in with GitHub.** You get a short code, and your browser opens at github.com/login/device to approve it. There's no token to create or copy.
2. **Pick your library.** If you haven't yet, setup opens the [bragbook-mcp GitHub App](https://github.com/apps/bragbook-mcp) install page. Choose *Only select repositories* and pick your library. The app can only **read** the repositories you pick.
3. **Choose an access level** (see below).
4. **Copy the config it prints.** For Claude Code:

   ```bash
   claude mcp add bragbook -- npx -y bragbook-mcp
   ```

   For Claude Desktop, Cursor and other MCP clients:

   ```json
   { "mcpServers": { "bragbook": { "command": "npx", "args": ["-y", "bragbook-mcp"] } } }
   ```

The config contains no secrets: your sign-in stays in a local file only you can read.

## Tools

| Tool | What it returns |
|---|---|
| `get_profile` | Basic facts (name, location, contact, …) and the sections of your profile |
| `get_timeline` | Jobs, projects, education and career gaps, most recent first; optional `from` / `to` (`YYYY-MM`) |
| `list_projects` | Projects with company, dates, role, tech stack and a one-line summary; filter by `company`, `skill` or `keyword` |
| `search` | Sections containing all the words of a query, with snippets; works for Chinese |
| `get_document` | One document (front matter and Markdown), e.g. `data/projects/x.md` |

All five are read-only. Nothing is ever written to your repository.

## Access levels and privacy

| Level | What assistants can see |
|---|---|
| `full` | Everything under `data/`, including `<!-- private -->` blocks. Use it for your own assistants. |
| `public` | Only files with `visibility: public-ok`. Private blocks are removed, along with any line that links to a hidden file. Career gaps are not computed, since a hidden job would look like a gap. |

At every level:

- Only `data/**/*.md` is readable. `inbox/`, `memory/`, `mentor/`, `.bragbook/` and the rules are never returned.
- Mentor comments and HTML comments are removed, and so is the `sources` field.
- A hidden file behaves exactly like a missing one, and search only sees the filtered text.

To serve both levels, add a second entry with `--level public`, for example `npx -y bragbook-mcp --level public`.

## Why it reads GitHub instead of a local clone

bragbook-mcp reads your library from GitHub on every request (with a one-minute cache), and there is no "local folder" mode. That is deliberate:

- **A clone has to be kept in sync.** Your library is updated from web sessions, other machines and your mentor. A clone that's a day old gives assistants a day-old record.
- **Clones lead to conflicts.** A local copy is one more place where edits pile up and need merging.
- **Nothing is gained.** Reading the library is all an assistant needs, and GitHub already has the current version.

## Commands

```text
npx bragbook-mcp setup     Sign in with GitHub, pick your library repository and access level
npx bragbook-mcp           Run the MCP server (stdio); this is what MCP clients start
npx bragbook-mcp status    Show sign-in, repository and access level
npx bragbook-mcp logout    Remove the saved sign-in and settings

--repo <owner/name>        Use this repository instead of the saved one
--level <public|full>      Use this access level instead of the saved one
```

## Other ways to sign in

If there is no saved sign-in (for example on a locked-down machine or in CI), bragbook-mcp tries these, in order:

1. The `GITHUB_TOKEN` environment variable. Use a [fine-grained token](https://github.com/settings/personal-access-tokens/new) with read-only **Contents** access to your library repository only, and pass `--repo owner/name`.
2. `gh auth token`, if the [GitHub CLI](https://cli.github.com) is installed and signed in.

If none of these works, the server still starts, and every tool tells the assistant to run `npx bragbook-mcp setup`.

## Where things are stored and how to revoke access

- Settings and sign-in are saved in `~/.config/bragbook-mcp/config.json` (or `$XDG_CONFIG_HOME/…`; on Windows, `%APPDATA%\bragbook-mcp\config.json`). The file can only be read by you (mode 600).
- `npx bragbook-mcp logout` deletes that file.
- To revoke the app itself, open [GitHub → Settings → Applications](https://github.com/settings/apps/authorizations), or uninstall the app from the repository.

## Using your own GitHub App

To use your own app, create a GitHub App with these settings:

- Repository permission **Contents**: read-only (Metadata read-only comes with it).
- **Enable Device Flow** turned on.
- No webhook, and no client secret or private key needed.

Then set `BRAGBOOK_GITHUB_CLIENT_ID` to your app's client ID for both `setup` and the server.

## Remote use (claude.ai, ChatGPT, mobile)

Planned: a self-hosted Cloudflare Worker that serves the same five tools over HTTP, using a secret link per client. See [docs/design.md](docs/design.md).

## Development

```bash
npm ci
npm test
npm run build
node dist/cli.js --help
```

## Releasing

Bump `version` in `package.json`, commit, then push a matching tag:

```bash
git tag v0.1.1 && git push origin v0.1.1
```

The `release` workflow runs the tests and publishes to npm with [trusted publishing](https://docs.npmjs.com/trusted-publishers), so no npm token is involved.

## License

[MIT](LICENSE)
