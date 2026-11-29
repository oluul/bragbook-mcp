import { posix } from "node:path";
import { stripHtmlComments, stripMentorBlocks } from "./markdown.js";

export type Level = "public" | "full";

/** Whether a document can be seen at a level. `ask` and missing visibility are not public; any level other than "full" acts as public. */
export function isVisible(frontMatter: Record<string, unknown>, valid: boolean, level: Level): boolean {
  if (level === "full") return true;
  return valid && frontMatter.visibility === "public-ok";
}

const PRIVATE_BLOCK = /<!--\s*private\b[\s\S]*?-->[\s\S]*?<!--\s*\/private\s*-->/gi;
const UNCLOSED_PRIVATE = /<!--\s*private\b[\s\S]*$/i;
const LINK = /\[[^\]]*\]\(\s*<?([^)\s>]+)>?[^)]*\)/g;

/** Resolve a Markdown link target relative to a document, or null for external links. */
function linkTarget(target: string, docPath: string): string | null {
  if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith("#")) return null;
  let t = target.replace(/[#?].*$/, "");
  try {
    t = decodeURIComponent(t);
  } catch {
    // keep as is
  }
  return t.startsWith("/") ? posix.normalize(t.slice(1)) : posix.normalize(posix.join(posix.dirname(docPath), t));
}

function linksToHidden(line: string, docPath: string, visible: Set<string>): boolean {
  for (const m of line.matchAll(LINK)) {
    // Any relative link to something that is not a visible document could reveal a hidden name.
    const p = linkTarget(m[1], docPath);
    if (p !== null && p !== docPath && !visible.has(p)) return true;
  }
  return false;
}

/** Filter a document body for a level. See docs/design.md §5. Any level other than "full" is filtered as public. */
export function filterBody(body: string, level: Level, visiblePaths: Set<string>, docPath: string): string {
  const isPublic = level !== "full";
  let md = body;
  if (isPublic) md = md.replace(PRIVATE_BLOCK, "").replace(UNCLOSED_PRIVATE, "");
  md = stripHtmlComments(stripMentorBlocks(md));
  if (isPublic) {
    md = md
      .split("\n")
      .filter((line) => !linksToHidden(line, docPath, visiblePaths))
      .join("\n");
  }
  return md.replace(/\n{3,}/g, "\n\n");
}
