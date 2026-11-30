import type { Doc } from "./library.js";
import { stripAnchors } from "./markdown.js";

export interface Profile {
  file: string;
  /** `- key：value` / `- key: value` bullets under 基本信息 / Basics. */
  basics: Record<string, string>;
  /** Each non-empty `##` section, by heading. */
  sections: Record<string, string>;
}

const PROFILE = "data/profile.md";
// Chinese and English template headings.
const BASICS = ["基本信息", "Basics"];

export function getProfile(docs: Doc[]): Profile | null {
  const doc = docs.find((d) => d.path === PROFILE);
  if (!doc) return null;
  const basics: Record<string, string> = {};
  const sections: Record<string, string> = {};
  for (const s of doc.sections.filter((x) => x.level === 2)) {
    const heading = stripAnchors(s.heading).trim();
    const text = s.text.trim();
    if (text) sections[heading] = text;
    if (!BASICS.includes(heading)) continue;
    for (const line of s.text.split("\n")) {
      const m = /^\s*[-*]\s*([^：:]+?)\s*[：:]\s*(.+?)\s*$/.exec(line);
      if (m) basics[m[1]] = m[2];
    }
  }
  return { file: doc.path, basics, sections };
}
