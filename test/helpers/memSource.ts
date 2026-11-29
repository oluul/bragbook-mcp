import type { Source } from "../../src/source/types.js";
import { NotFoundError } from "../../src/source/types.js";

/** A Source over an in-memory map of path → content. */
export function memSource(files: Record<string, string>): Source {
  return {
    list: async (prefix) => Object.keys(files).filter((p) => p.startsWith(prefix)).sort(),
    read: async (p) => {
      if (!(p in files)) throw new NotFoundError(p);
      return files[p];
    },
  };
}

export const fm = (fields: Record<string, string>, body = "") =>
  `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join("\n")}\n---\n${body}`;
