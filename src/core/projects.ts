import type { Doc } from "./library.js";
import { fromMonth, toMonth } from "./months.js";
import { isProject, resolveCompany, slugOf } from "./timeline.js";

export interface ProjectSummary {
  name: string;
  company?: string;
  start?: string;
  end?: string;
  role?: string;
  tech: string[];
  summary: string;
  file: string;
}

export interface ProjectFilter {
  company?: string;
  skill?: string;
  keyword?: string;
}

const EPOCH = new Date(0);
// Chinese and English template headings.
const SUMMARY = ["一句话概述", "Summary"];
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x) => x !== null && x !== undefined).map(String) : []);
const text = (v: unknown): string | undefined => (typeof v === "string" && v.trim() ? v.trim() : typeof v === "number" ? String(v) : undefined);
const month = (v: unknown): string | undefined => {
  if (v === "present") return "present";
  const m = toMonth(v, EPOCH);
  return m === null ? undefined : fromMonth(m);
};

/** Projects matching all given filters (case-insensitive), most recent first. */
export function listProjects(docs: Doc[], f: ProjectFilter): ProjectSummary[] {
  const company = f.company?.trim().toLowerCase();
  const skill = f.skill?.trim().toLowerCase();
  const keyword = f.keyword?.trim().toLowerCase();
  const out: { p: ProjectSummary; sort: number }[] = [];
  for (const d of docs.filter(isProject)) {
    const fm = d.frontMatter;
    const p: ProjectSummary = {
      name: text(fm.name) ?? slugOf(d.path),
      company: resolveCompany(d, docs),
      start: month(fm.start),
      end: month(fm.end),
      role: text(fm.role),
      tech: list(fm.tech),
      summary: d.sections.find((s) => SUMMARY.includes(s.heading.trim()))?.text.trim() ?? "",
      file: d.path,
    };
    const tags = list(fm.tags);
    if (company && !(p.company?.toLowerCase().includes(company) || String(fm.experience ?? "").toLowerCase() === company)) continue;
    if (skill && ![...p.tech, ...tags].some((t) => t.toLowerCase() === skill)) continue;
    if (keyword && ![p.name, p.summary, ...tags, d.body].some((t) => t.toLowerCase().includes(keyword))) continue;
    for (const k of Object.keys(p) as (keyof ProjectSummary)[]) if (p[k] === undefined) delete p[k];
    out.push({ p, sort: toMonth(fm.start, EPOCH) ?? -1 });
  }
  return out.sort((a, b) => b.sort - a.sort || (a.p.file < b.p.file ? -1 : 1)).map((x) => x.p);
}
