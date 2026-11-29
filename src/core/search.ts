import type { Doc } from "./library.js";
import { stripAnchors } from "./markdown.js";

export interface SearchHit {
  file: string;
  section: string;
  snippet: string;
}

const CONTEXT = 60;
const MAX_LIMIT = 50;

function count(haystack: string, needle: string): number {
  let n = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + needle.length)) n++;
  return n;
}

function snippet(text: string, term: string): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const i = Math.max(0, flat.toLowerCase().indexOf(term));
  const from = Math.max(0, i - CONTEXT);
  const to = Math.min(flat.length, i + term.length + CONTEXT);
  return (from > 0 ? "…" : "") + flat.slice(from, to) + (to < flat.length ? "…" : "");
}

/** Sections containing every whitespace-separated term (case-insensitive), best first. */
export function search(docs: Doc[], query: string, limit = 10): SearchHit[] {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  const n = Math.min(MAX_LIMIT, Math.max(1, Math.floor(limit) || 1));
  const hits: { hit: SearchHit; score: number; order: number }[] = [];
  let order = 0;
  for (const d of docs) {
    for (const s of d.sections) {
      order++;
      const heading = stripAnchors(s.heading);
      const hay = `${heading}\n${s.text}`.toLowerCase();
      if (!terms.every((t) => hay.includes(t))) continue;
      const score = terms.reduce((sum, t) => sum + count(hay, t), 0);
      hits.push({ hit: { file: d.path, section: heading, snippet: snippet(s.text || heading, terms[0]) }, score, order });
    }
  }
  return hits.sort((a, b) => b.score - a.score || a.order - b.order).slice(0, n).map((h) => h.hit);
}
