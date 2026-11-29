import type { Source } from "../source/types.js";
import { NotFoundError } from "../source/types.js";
import { parseDocument, splitSections, type Section } from "./markdown.js";
import { filterBody, isVisible, type Level } from "./privacy.js";
import { isExperience, slugOf } from "./timeline.js";

export interface Doc {
  path: string;
  /** Front matter without `sources`. */
  frontMatter: Record<string, unknown>;
  /** Body filtered for the library's level. */
  body: string;
  sections: Section[];
}

const DATA_FILE = /^data\/.+\.md$/;
const CONCURRENCY = 8;

async function mapLimit<T, R>(items: T[], limit: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

/** All documents under data/ that are visible at one access level, already filtered. */
export class Library {
  constructor(private readonly source: Source, readonly level: Level) {}

  async docs(): Promise<Doc[]> {
    const paths = (await this.source.list("data/")).filter((p) => DATA_FILE.test(p) && !p.includes("/../"));
    const raw = await mapLimit(paths, CONCURRENCY, async (path) => {
      try {
        return { path, ...parseDocument(await this.source.read(path)) };
      } catch (e) {
        if (e instanceof NotFoundError) return null; // removed between list and read
        throw e;
      }
    });
    const visible = raw.filter((d): d is NonNullable<typeof d> => d !== null && isVisible(d.frontMatter, d.valid, this.level));
    const visiblePaths = new Set(visible.map((d) => d.path));
    const visibleExperiences = new Set(
      visible.filter((d) => isExperience({ path: d.path, frontMatter: d.frontMatter, body: "", sections: [] })).map((d) => slugOf(d.path)),
    );
    return visible
      .map(({ path, frontMatter, body }) => {
        const { sources: _sources, ...fm } = frontMatter;
        // `experience` names a file (usually the company); hide it when that experience is not visible.
        if (this.level !== "full" && fm.experience !== undefined && fm.experience !== "personal" && !visibleExperiences.has(String(fm.experience))) {
          delete fm.experience;
        }
        const filtered = filterBody(body, this.level, visiblePaths, path);
        return { path, frontMatter: fm, body: filtered, sections: splitSections(filtered) };
      })
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  }

  async get(path: string): Promise<Doc | undefined> {
    return (await this.docs()).find((d) => d.path === path);
  }
}
