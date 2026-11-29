import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { AuthError } from "../source/types.js";
import { VERSION } from "../version.js";
import type { Library } from "./library.js";
import { getProfile } from "./profile.js";
import { listProjects } from "./projects.js";
import { search } from "./search.js";
import { buildTimeline } from "./timeline.js";

const AUTH_HINT =
  "Not signed in to GitHub, or the sign-in has expired. Run `npx bragbook-mcp setup` in a terminal, then restart this MCP server.";
const MONTH = z.string().regex(/^\d{4}-\d{2}$/, "Use YYYY-MM");
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

/** Map a user-supplied document path to `data/…md`, or null if it is not one. */
export function normalizeDocPath(input: string): string | null {
  let p: string;
  try {
    p = decodeURIComponent(input.trim());
  } catch {
    return null;
  }
  if (p.includes("\\") || p.includes("\0") || p.startsWith("/")) return null;
  if (p.split("/").some((seg) => seg === ".." || seg === "." || seg === "")) return null;
  if (!p.startsWith("data/")) p = `data/${p}`;
  return /^data\/.+\.md$/.test(p) ? p : null;
}

function ok(result: Record<string, unknown>): CallToolResult {
  return { structuredContent: result, content: [{ type: "text", text: JSON.stringify(result, null, 2) }] };
}

function fail(message: string): CallToolResult {
  return { isError: true, content: [{ type: "text", text: message }] };
}

type OnError = (tool: string, err: unknown) => void;

async function guarded(tool: string, onError: OnError | undefined, fn: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (e) {
    try {
      onError?.(tool, e);
    } catch {
      // never let reporting break a tool
    }
    if (e instanceof AuthError) return fail(AUTH_HINT);
    return fail(`Could not read the library from GitHub: ${e instanceof Error ? e.message : String(e)}`);
  }
}

export function instructions(repo: string, level: Library["level"]): string {
  const publicNote = level === "public" ? " Only content the owner marked as public is visible." : "";
  return (
    `bragbook-mcp gives read-only access to a career record kept with bragbook (repository ${repo}). Access level: ${level}.${publicNote} ` +
    "Start with get_profile or get_timeline, use list_projects or search to find material, then get_document for details. " +
    "Only state facts these tools return; do not invent numbers, technologies or results."
  );
}

/** An MCP server exposing the five read-only tools over one library. */
/** `onError` receives tool failures (never the arguments), e.g. for the local error log. */
export function createServer(library: Library, opts: { repo: string; now?: () => Date; onError?: OnError }): McpServer {
  const g = (tool: string, fn: () => Promise<CallToolResult>) => guarded(tool, opts.onError, fn);
  const now = opts.now ?? (() => new Date());
  const server = new McpServer({ name: "bragbook-mcp", version: VERSION }, { instructions: instructions(opts.repo, library.level) });

  server.registerTool(
    "get_profile",
    {
      title: "Profile",
      description: "Get the person's profile: basic facts (name, location, contact, …) and each profile section such as positioning and what they are looking for.",
      annotations: READ_ONLY,
    },
    () => g("get_profile", async () => {
      const p = getProfile(await library.docs());
      return ok(p ? { found: true, ...p } : { found: false });
    }),
  );

  server.registerTool(
    "get_timeline",
    {
      title: "Timeline",
      description: "List jobs, projects, education and (at full access) career gaps of 2+ months, most recent first; optionally only those overlapping from/to (YYYY-MM).",
      inputSchema: { from: MONTH.optional(), to: MONTH.optional() },
      annotations: READ_ONLY,
    },
    ({ from, to }) => g("get_timeline", async () => ok({ entries: buildTimeline(await library.docs(), library.level, { from, to, now: now() }) })),
  );

  server.registerTool(
    "list_projects",
    {
      title: "Projects",
      description: "List projects with company, dates, role, tech stack, one-line summary and document path; filter by company, skill (exact tech or tag) or keyword.",
      inputSchema: { company: z.string().optional(), skill: z.string().optional(), keyword: z.string().optional() },
      annotations: READ_ONLY,
    },
    (filter) => g("list_projects", async () => ok({ projects: listProjects(await library.docs(), filter) })),
  );

  server.registerTool(
    "search",
    {
      title: "Search",
      description: "Full-text search (case-insensitive, works for Chinese) across the record; returns file, section and a snippet for sections containing every word of the query.",
      inputSchema: { query: z.string().min(1), limit: z.number().int().min(1).max(50).optional() },
      annotations: READ_ONLY,
    },
    ({ query, limit }) => g("search", async () => ok({ results: search(await library.docs(), query, limit) })),
  );

  server.registerTool(
    "get_document",
    {
      title: "Document",
      description: "Read one document by path (e.g. data/projects/x.md, as returned by the other tools): its front matter and Markdown, filtered for the access level.",
      inputSchema: { path: z.string() },
      annotations: READ_ONLY,
    },
    ({ path }) => g("get_document", async () => {
      const p = normalizeDocPath(path);
      const doc = p ? await library.get(p) : undefined;
      if (!doc) return fail(`Not found: ${path}. Use get_timeline or list_projects to find document paths.`);
      return ok({ path: doc.path, front_matter: doc.frontMatter, markdown: doc.body });
    }),
  );

  return server;
}
