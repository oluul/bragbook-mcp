import type { Doc } from "./library.js";
import { fromMonth, toMonth } from "./months.js";
import type { Level } from "./privacy.js";

export interface TimelineEntry {
  kind: "work" | "project" | "education" | "gap";
  name: string;
  role?: string;
  company?: string;
  start: string;
  /** "present" when ongoing; omitted when the record has no end. */
  end?: string;
  file?: string;
}

const KIND_ORDER = { work: 0, project: 1, education: 2, gap: 3 } as const;
const MIN_GAP_MONTHS = 2;
// Chinese and English template headings.
const EDUCATION = ["教育", "Education"];

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() !== "" ? v.trim() : typeof v === "number" ? String(v) : undefined;

export const slugOf = (path: string) => path.replace(/^.*\//, "").replace(/\.md$/, "");

export const isExperience = (d: Doc) => d.frontMatter.type === "experience" || d.path.startsWith("data/experiences/");
export const isProject = (d: Doc) => d.frontMatter.type === "project" || d.path.startsWith("data/projects/");

/** Company name for a project: the visible experience its `experience` field names, or "personal". */
export function resolveCompany(project: Doc, docs: Doc[]): string | undefined {
  const exp = str(project.frontMatter.experience);
  if (!exp) return undefined;
  if (exp === "personal") return "personal";
  const d = docs.find((x) => isExperience(x) && slugOf(x.path) === exp);
  return d ? str(d.frontMatter.company) : undefined;
}

interface Span {
  entry: TimelineEntry;
  start: number;
  end: number;
  /** No valid end date: unknown how long it lasted. */
  open?: boolean;
}

function span(entry: Omit<TimelineEntry, "start" | "end">, start: unknown, end: unknown, now: Date): Span | null {
  const s = toMonth(start, now);
  if (s === null) return null;
  const e = toMonth(end, now);
  const out: TimelineEntry = { ...entry, start: fromMonth(s) };
  if (end === "present") out.end = "present";
  else if (e !== null) out.end = fromMonth(e);
  for (const k of Object.keys(out) as (keyof TimelineEntry)[]) if (out[k] === undefined) delete out[k];
  return { entry: out, start: s, end: e ?? s, open: e === null };
}

function educationSpans(docs: Doc[], now: Date): Span[] {
  const doc = docs.find((d) => d.path === "data/education.md");
  const section = doc?.sections.find((s) => s.level === 2 && EDUCATION.includes(s.heading.trim()));
  if (!section) return [];
  const spans: Span[] = [];
  for (const line of section.text.split("\n")) {
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
    const m = /^(\d{4}-\d{2})\s*~\s*(\d{4}-\d{2}|present)$/.exec(cells[0] ?? "");
    if (!m || !cells[1]) continue;
    const s = span({ kind: "education", name: cells[1], role: cells[2] || undefined, file: doc!.path }, m[1], m[2], now);
    if (s) spans.push(s);
  }
  return spans;
}

function gaps(work: Span[], now: Date): Span[] {
  const sorted = [...work].sort((a, b) => a.start - b.start);
  const out: Span[] = [];
  let coveredTo: number | null = null;
  const add = (from: number, to: number, ongoing: boolean) => {
    if (to - from + 1 < MIN_GAP_MONTHS) return;
    const entry: TimelineEntry = { kind: "gap", name: "gap", start: fromMonth(from), end: ongoing ? "present" : fromMonth(to) };
    out.push({ entry, start: from, end: to });
  };
  // After a job with no end date we cannot know whether there was a gap.
  let unknown = false;
  for (const w of sorted) {
    if (coveredTo !== null && !unknown && w.start > coveredTo + 1) add(coveredTo + 1, w.start - 1, false);
    if (coveredTo === null || w.end >= coveredTo) unknown = Boolean(w.open);
    coveredTo = coveredTo === null ? w.end : Math.max(coveredTo, w.end);
  }
  const current = toMonth("present", now)!;
  if (coveredTo !== null && !unknown && coveredTo < current) add(coveredTo + 1, current, true);
  return out;
}

/** Work, projects, education and (at `full` only) gaps, most recent first. */
export function buildTimeline(docs: Doc[], level: Level, opts: { from?: string; to?: string; now: Date }): TimelineEntry[] {
  const { now } = opts;
  const work: Span[] = [];
  const spans: Span[] = [];
  for (const d of docs) {
    const fm = d.frontMatter;
    if (isExperience(d)) {
      const s = span({ kind: "work", name: str(fm.company) ?? slugOf(d.path), role: str(fm.title), file: d.path }, fm.start, fm.end, now);
      if (s) work.push(s);
    } else if (isProject(d)) {
      const s = span({ kind: "project", name: str(fm.name) ?? slugOf(d.path), role: str(fm.role), company: resolveCompany(d, docs), file: d.path }, fm.start, fm.end, now);
      if (s) spans.push(s);
    }
  }
  spans.push(...work, ...educationSpans(docs, now));
  if (level === "full") spans.push(...gaps(work, now));

  const from = opts.from ? toMonth(opts.from, now) : null;
  const to = opts.to ? toMonth(opts.to, now) : null;
  return spans
    .filter((s) => (from === null || s.end >= from) && (to === null || s.start <= to))
    .sort((a, b) => b.start - a.start || KIND_ORDER[a.entry.kind] - KIND_ORDER[b.entry.kind])
    .map((s) => s.entry);
}
