# bragbook-mcp

**Let your AI assistants read your career record.**

[bragbook](https://github.com/oluul/bragbook) keeps your jobs, projects, decisions and results as Markdown in a private GitHub repository. bragbook-mcp connects that record to the AI tools you already use (Claude, Codex, Cursor, VS Code and more). Then, when you ask for a résumé, interview prep or a reply to a recruiter, the assistant can look up the facts instead of asking you again.

> [!IMPORTANT]
> **It only reads.** bragbook-mcp never changes your repository. It doesn't think either: it finds and filters your data, and your assistant does the writing.

---

## Simple use

### Get started in two steps

You need [Node.js](https://nodejs.org) 20 or later and a bragbook library on GitHub.

**Step 1.** Run this once in a terminal:

```bash
npx bragbook-mcp setup
```

It walks you through everything:

1. **Sign in with GitHub in your browser.** There's no token to copy.
2. **Pick your library.** The first time, GitHub asks you to install the bragbook-mcp app. Choose *Only select repositories* and pick your library; the app can only read what you pick.
3. **Choose an access level:** `full` for your own assistants, or `public` (only content you marked public).
4. **Add it to your AI tools.** Setup finds the AI tools on your computer and adds bragbook to them, after asking once:
   Claude Code · Claude Desktop · Codex (CLI, app and IDE extension) · Cursor · VS Code · Windsurf · Kiro · Gemini CLI · GitHub Copilot CLI.

**Step 2.** Restart your AI tool and ask:

> "Show my career timeline from bragbook."

To check the connection first, run `npx bragbook-mcp status` (it lists which AI tools have bragbook), or `claude mcp list` in Claude Code (it should say *Connected*).

> [!TIP]
> **Started using another AI tool later?** Run `npx bragbook-mcp install`. It adds bragbook to the new tool without signing in again.

Prefer clicking? After step 1, you can also add it with a button:

[![Add to Cursor](https://cursor.com/deeplink/mcp-install-dark.svg)](https://cursor.com/en/install-mcp?name=bragbook&config=eyJjb21tYW5kIjoibnB4IiwiYXJncyI6WyIteSIsImJyYWdib29rLW1jcCJdfQ==)
[![Add to VS Code](https://img.shields.io/badge/VS_Code-Add_bragbook-0098FF?logo=visualstudiocode&logoColor=white)](https://insiders.vscode.dev/redirect/mcp/install?name=bragbook&config=%7B%22command%22%3A%22npx%22%2C%22args%22%3A%5B%22-y%22%2C%22bragbook-mcp%22%5D%7D)

### What you can ask

Just talk normally. You don't need to know any tool names.

| You want to | Try saying |
|---|---|
| Tailor a résumé | "Here's a job description: … Use my bragbook to write a résumé for it, with the three most relevant projects." |
| Prepare for interviews | "From my projects, prepare five STAR stories: a technical decision, a conflict, a failure, …" |
| Introduce yourself | "Write a one-minute self-introduction, in Chinese and in English." |
| Answer a recruiter | "A recruiter asks if I've led a team and worked on high-traffic systems. Find evidence in my record and draft a reply." |
| Write a profile | "Write my LinkedIn About section from my experience." |
| Performance review | "Summarise my results at my current company as review points." |
| Spot weak points | "Are there gaps in my timeline? How should I explain them in an interview?" |

### Tips

- **Say "bragbook"** ("use my bragbook", "check my career record") so the assistant looks things up instead of guessing.
- **Ask where a claim comes from.** "Which file says that?" makes the assistant check the source with `get_document`. bragbook-mcp already tells assistants not to invent facts the tools didn't return, but checking is cheap.
- **New facts go into your library**, not here: in a bragbook session, say "record this: …". The next lookup sees it, because bragbook-mcp always reads the latest version from GitHub.
- **Mind the access level.** `full` includes private notes, which is fine for drafting with your own assistant. For anything you'll share, ask for "public content only", or use a second `public` entry (`npx bragbook-mcp install --level public`, see [Advanced use](#advanced-use)) so private content is never read in the first place.

### Is my data safe?

- **Read-only**, and only the `data/` folder: your notes, preferences and mentor comments are never read.
- **Your sign-in stays on your computer**, in a file only you can read. No token is written into your AI tools' settings.
- **`public` hides private content**: only files you marked `public-ok`, with private blocks removed.

> [!IMPORTANT]
> What the tools return goes to your AI tool, and so to its provider, like anything you type there. **Use `public` for anything you'll share.**

Something not working? Run `npx bragbook-mcp doctor` (see [Troubleshooting](#troubleshooting)).

---

## Advanced use

<details>
<summary><b>Commands and options</b></summary>

```text
npx bragbook-mcp setup       Sign in, pick your library and access level, add to your AI tools
npx bragbook-mcp install     Add bragbook to AI tools on this computer (e.g. one you started using later)
npx bragbook-mcp uninstall   Remove bragbook from your AI tools
npx bragbook-mcp status      Show sign-in, repository, access level and which AI tools have bragbook
npx bragbook-mcp doctor      Print a report to share when something doesn't work
npx bragbook-mcp logout      Remove the saved sign-in and settings
npx bragbook-mcp             Run the MCP server (your AI tools start this; you don't need to)

--repo <owner/name>          Use this repository instead of the saved one
--level <public|full>        Use this access level instead of the saved one
                             (install/uninstall: --level public manages a separate "bragbook-public" entry)
--only <tools>               install/uninstall: only these, comma-separated:
                             claude-code, claude-desktop, codex, cursor, vscode, windsurf, kiro, gemini, copilot-cli
--yes                        install/uninstall: don't ask
```

**Two entries, two levels.** To have both `full` (for you) and `public` (for sharing):

```bash
npx bragbook-mcp install --level public
```

This adds a second entry, `bragbook-public`, next to `bragbook`.

</details>

<details>
<summary><b>The five tools</b></summary>

Assistants pick these on their own; you rarely need the names.

| Tool | What it returns |
|---|---|
| `get_profile` | Basic facts (name, location, contact, …) and the sections of your profile |
| `get_timeline` | Jobs, projects, education and career gaps, most recent first; optional `from` / `to` (`YYYY-MM`) |
| `list_projects` | Projects with company, dates, role, tech stack and a one-line summary; filter by `company`, `skill` or `keyword` |
| `search` | Sections containing all the words of a query, with snippets; works for Chinese |
| `get_document` | One document (front matter and Markdown), e.g. `data/projects/x.md` |

</details>

<details>
<summary><b>Access levels and privacy in detail</b></summary>

| Level | What assistants can see |
|---|---|
| `full` | Everything under `data/`, including `<!-- private -->` blocks |
| `public` | Only files with `visibility: public-ok`. Private blocks are removed, along with lines that link to hidden files, and a project's `experience` when that experience is hidden. Career gaps are not computed, because a hidden job would look like a gap. |

At every level:
- only `data/**/*.md` is readable; `inbox/`, `memory/`, `mentor/`, `.bragbook/` and the rules never are;
- mentor comments, HTML comments and the `sources` field are removed;
- a hidden file behaves exactly like a missing one, and search only sees the filtered text.

bragbook-mcp itself talks only to GitHub. Errors are logged on your computer only (see Troubleshooting).

</details>

<a name="add-it-to-other-ai-tools"></a>
<details>
<summary><b>Add it to other AI tools, or by hand</b></summary>

`npx bragbook-mcp install` handles the nine tools listed above. If a settings file can't be edited safely (for example it contains comments), it's left untouched and you get a snippet to paste. For other tools, add it by hand:

**Claude Code**

```bash
claude mcp add -s user bragbook -- npx -y bragbook-mcp
```

**Most tools** (Claude Desktop, Cursor, Windsurf, Kiro, Gemini CLI, Cline: *MCP Servers → Configure*), in the `mcpServers` section:

```json
{ "mcpServers": { "bragbook": { "command": "npx", "args": ["-y", "bragbook-mcp"] } } }
```

**Codex** (`~/.codex/config.toml`, shared by the CLI, desktop app and IDE extension):

```toml
[mcp_servers.bragbook]
command = "npx"
args = ["-y", "bragbook-mcp"]
```

**Zed** (`settings.json`):

```json
{ "context_servers": { "bragbook": { "command": "npx", "args": ["-y", "bragbook-mcp"], "env": {} } } }
```

**OpenCode** (`opencode.json`):

```json
{ "mcp": { "bragbook": { "type": "local", "command": ["npx", "-y", "bragbook-mcp"], "enabled": true } } }
```

If a desktop app says `npx` isn't found (common when Node.js was installed with nvm or Homebrew), use the full path from `which npx` as the command, or let `npx bragbook-mcp install` do it.

</details>

<a name="troubleshooting"></a>
<details>
<summary><b>Troubleshooting</b></summary>

**First, run:**

```bash
npx bragbook-mcp doctor
```

This prints your versions, sign-in state, whether GitHub can be reached, which AI tools have bragbook, and recent errors. It contains no tokens and none of your career content, so you can paste it into [an issue](https://github.com/oluul/bragbook-mcp/issues/new).

| Symptom | What to do |
|---|---|
| A tool I installed later doesn't have bragbook | `npx bragbook-mcp install` |
| An AI tool shows the server as failed or not connected | Restart the tool and check `node --version` is 20 or later. If it still fails, run `npx bragbook-mcp install` again (this fixes it after a Node.js upgrade), then `doctor`. |
| Tools answer "run `npx bragbook-mcp setup`" | You're not signed in or the sign-in expired: run setup again, then restart the AI tool. |
| "Could not read the library from GitHub: Not Found" | The app can't see your repository. Install it on the repository again via [the app page](https://github.com/apps/bragbook-mcp), or run setup. |
| Install says "couldn't read …" | That settings file has comments or another format we don't edit. Paste the snippet it printed. |
| You get an old version | Use `bragbook-mcp@latest` instead of `bragbook-mcp` in the command. |
| The assistant doesn't use the tools | Say "bragbook" in your request, and check the tools are listed (`/mcp` in Claude Code). |

**Error log:** errors are written to `bragbook-mcp.log` next to the config file (see below). Tokens are redacted, and it never leaves your computer.

</details>

<details>
<summary><b>Other ways to sign in</b></summary>

Without a saved sign-in (for example on a locked-down machine or in CI), bragbook-mcp tries, in order:

1. The `GITHUB_TOKEN` environment variable. Use a [fine-grained token](https://github.com/settings/personal-access-tokens/new) with read-only **Contents** on your library only, and pass `--repo owner/name`.
2. `gh auth token`, if the [GitHub CLI](https://cli.github.com) is signed in.

If neither works, the server still starts, and every tool tells the assistant to run setup.

</details>

<details>
<summary><b>Where things are stored and how to revoke access</b></summary>

- Settings and sign-in: `~/.config/bragbook-mcp/config.json` (or `$XDG_CONFIG_HOME/…`; Windows: `%APPDATA%\bragbook-mcp\config.json`). Only you can read it. The error log sits next to it.
- When bragbook is added to an AI tool's settings file, the previous version is kept as `<file>.bragbook-mcp.bak`.
- `npx bragbook-mcp logout` deletes the sign-in, and `npx bragbook-mcp uninstall` removes bragbook from your AI tools.
- To revoke the app itself: [GitHub → Settings → Applications](https://github.com/settings/apps/authorizations), or uninstall it from the repository.

</details>

<details>
<summary><b>Why it reads GitHub instead of a local copy</b></summary>

There's no "local folder" mode, on purpose:

- **A local copy goes stale.** Your library is updated from web sessions, other computers and your mentor.
- **Copies cause conflicts.** It's one more place where edits pile up.
- **Nothing is gained.** Reading is all an assistant needs, and GitHub always has the current version (bragbook-mcp caches for one minute).

</details>

<details>
<summary><b>Using your own GitHub App</b></summary>

Create a GitHub App with:
- repository permission **Contents**: read-only (Metadata comes with it);
- **Enable Device Flow** turned on;
- no webhook, and no client secret or private key.

Then set `BRAGBOOK_GITHUB_CLIENT_ID` to its client ID for both `setup` and the server.

</details>

<details>
<summary><b>Remote use (claude.ai, ChatGPT, mobile)</b></summary>

Planned: a self-hosted Cloudflare Worker that serves the same five tools over HTTP, with a secret link per client. See [docs/design.md](docs/design.md).

</details>

<details>
<summary><b>Contributing and releasing</b></summary>

```bash
npm ci
npm test
npm run build
node dist/cli.js --help
```

To release, bump `version` in `package.json`, commit, and push a matching tag (`git tag v0.2.0 && git push origin v0.2.0`). The `release` workflow runs the tests and publishes to npm with [trusted publishing](https://docs.npmjs.com/trusted-publishers).

</details>

## License

[MIT](LICENSE)
