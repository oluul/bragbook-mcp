import { VERSION } from "../version.js";
import { AuthError, NotFoundError, type Source } from "./types.js";

export const API = "https://api.github.com";

type Fetch = typeof fetch;

/** GET a GitHub REST API URL; maps 401 → AuthError, 404 → NotFoundError. */
export async function githubGet(fetchFn: Fetch, token: string, url: string, accept = "application/vnd.github+json"): Promise<Response> {
  const res = await fetchFn(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: accept,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": `bragbook-mcp/${VERSION}`,
    },
  });
  if (res.ok) return res;
  let message = res.statusText;
  try {
    message = ((await res.json()) as { message?: string }).message ?? message;
  } catch {
    // not JSON
  }
  if (res.status === 401) throw new AuthError(message || "Unauthorized");
  if (res.status === 404) throw new NotFoundError(message || "Not Found");
  throw new Error(`GitHub API ${res.status}: ${message}`);
}

export interface GitHubSourceOptions {
  /** "owner/name" */
  repo: string;
  token: () => Promise<string>;
  fetch?: Fetch;
  /** How long the file list is reused before asking GitHub again. */
  ttlMs?: number;
  now?: () => number;
}

/** Reads a repository through the REST API: one tree call per TTL, blobs cached by sha. */
export class GitHubSource implements Source {
  private readonly fetchFn: Fetch;
  private readonly ttlMs: number;
  private readonly now: () => number;
  private branch?: string;
  private tree?: { at: number; files: Map<string, string> };
  private readonly blobs = new Map<string, string>();

  constructor(private readonly o: GitHubSourceOptions) {
    this.fetchFn = o.fetch ?? fetch;
    this.ttlMs = o.ttlMs ?? 60_000;
    this.now = o.now ?? Date.now;
  }

  private async get(path: string, accept?: string): Promise<Response> {
    return githubGet(this.fetchFn, await this.o.token(), `${API}/repos/${this.o.repo}${path}`, accept);
  }

  private async files(): Promise<Map<string, string>> {
    if (this.tree && this.now() - this.tree.at < this.ttlMs) return this.tree.files;
    if (!this.branch) {
      this.branch = ((await (await this.get("")).json()) as { default_branch: string }).default_branch;
    }
    const body = (await (await this.get(`/git/trees/${encodeURIComponent(this.branch)}?recursive=1`)).json()) as {
      tree: { path: string; type: string; sha: string }[];
    };
    const files = new Map(body.tree.filter((e) => e.type === "blob").map((e) => [e.path, e.sha] as const));
    this.tree = { at: this.now(), files };
    return files;
  }

  async list(prefix: string): Promise<string[]> {
    return [...(await this.files()).keys()].filter((p) => p.startsWith(prefix)).sort();
  }

  async read(path: string): Promise<string> {
    const sha = (await this.files()).get(path);
    if (!sha) throw new NotFoundError(path);
    let text = this.blobs.get(sha);
    if (text === undefined) {
      text = await (await this.get(`/git/blobs/${sha}`, "application/vnd.github.raw")).text();
      this.blobs.set(sha, text);
    }
    return text;
  }
}
