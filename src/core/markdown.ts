import { parse as parseYaml } from "yaml";

export interface Section {
  /** Heading text without the leading #s; "" for text before the first heading. */
  heading: string;
  /** 1–6 for headings, 0 for text before the first heading. */
  level: number;
  /** Section text, without the heading line. */
  text: string;
}

export interface ParsedDocument {
  frontMatter: Record<string, unknown>;
  body: string;
  /** False when front matter is missing or is not valid YAML. */
  valid: boolean;
}

const FENCE = /^\s*(```|~~~)/;

/** Split a Markdown file into YAML front matter and body. */
export function parseDocument(raw: string): ParsedDocument {
  const text = raw.replace(/\r\n?/g, "\n");
  const m = /^---\n([\s\S]*?)\n---[ \t]*(?:\n|$)/.exec(text);
  if (!m) return { frontMatter: {}, body: text, valid: false };
  const body = text.slice(m[0].length);
  try {
    const data: unknown = parseYaml(m[1]);
    if (data && typeof data === "object" && !Array.isArray(data)) {
      return { frontMatter: data as Record<string, unknown>, body, valid: true };
    }
  } catch {
    // fall through: invalid YAML
  }
  return { frontMatter: {}, body, valid: false };
}

/** Remove all HTML comments (template guidance, markers). */
export function stripHtmlComments(md: string): string {
  return md.replace(/<!--[\s\S]*?-->/g, "");
}

/** Remove bragbook mentor comment blocks: a blockquote starting with `> [!mentor]`. */
export function stripMentorBlocks(md: string): string {
  const out: string[] = [];
  let inBlock = false;
  for (const line of md.split("\n")) {
    if (!inBlock && /^\s*>\s*\[!mentor\]/i.test(line)) {
      inBlock = true;
      continue;
    }
    if (inBlock) {
      if (/^\s*>/.test(line)) continue;
      inBlock = false;
    }
    out.push(line);
  }
  return out.join("\n");
}

/** Split a body into sections by ATX headings, ignoring fenced code blocks. */
export function splitSections(body: string): Section[] {
  const sections: Section[] = [];
  let current: Section = { heading: "", level: 0, text: "" };
  let inFence = false;
  for (const line of body.split("\n")) {
    if (FENCE.test(line)) inFence = !inFence;
    const h = inFence ? null : /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (h) {
      sections.push(current);
      current = { heading: h[2], level: h[1].length, text: "" };
    } else {
      current.text += line + "\n";
    }
  }
  sections.push(current);
  // Each line got a "\n"; the last one did not have it in the body.
  const last = sections[sections.length - 1];
  last.text = last.text.slice(0, -1);
  // Omit an empty preamble so the first entry is the first heading.
  return sections.filter((s, i) => i > 0 || s.text.trim() !== "");
}

/** Remove a trailing `{#anchor}` from a heading. */
export function stripAnchors(heading: string): string {
  return heading.replace(/\s*\{#[^}]*\}\s*$/, "");
}
