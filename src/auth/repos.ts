import { API, githubGet } from "../source/github.js";
import { NotFoundError } from "../source/types.js";

type Fetch = typeof fetch;

function nextLink(res: Response): string | null {
  const m = /<([^>]+)>;\s*rel="next"/.exec(res.headers.get("link") ?? "");
  return m ? m[1] : null;
}

/** "owner/name" of every repository the bragbook-mcp app can read for this user. */
export async function listReadableRepos(fetchFn: Fetch, token: string): Promise<string[]> {
  const inst = (await (await githubGet(fetchFn, token, `${API}/user/installations?per_page=100`)).json()) as { installations: { id: number }[] };
  const repos: string[] = [];
  for (const { id } of inst.installations) {
    let url: string | null = `${API}/user/installations/${id}/repositories?per_page=100`;
    while (url) {
      const res: Response = await githubGet(fetchFn, token, url);
      repos.push(...((await res.json()) as { repositories: { full_name: string }[] }).repositories.map((r) => r.full_name));
      url = nextLink(res);
    }
  }
  return [...new Set(repos)];
}

/** A bragbook library has `.bragbook/config.md`. */
export async function isBragbookRepo(fetchFn: Fetch, token: string, repo: string): Promise<boolean> {
  try {
    await githubGet(fetchFn, token, `${API}/repos/${repo}/contents/.bragbook/config.md`);
    return true;
  } catch (e) {
    if (e instanceof NotFoundError) return false;
    throw e;
  }
}
