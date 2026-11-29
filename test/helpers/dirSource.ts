import { readdir, readFile } from "node:fs/promises";
import { join, relative, sep } from "node:path";
import type { Source } from "../../src/source/types.js";
import { NotFoundError } from "../../src/source/types.js";

/** A Source over a local directory. Tests only: the product reads GitHub. */
export function dirSource(root: string): Source {
  return {
    async list(prefix) {
      const files = await readdir(root, { recursive: true, withFileTypes: true });
      return files
        .filter((f) => f.isFile())
        .map((f) => relative(root, join(f.parentPath, f.name)).split(sep).join("/"))
        .filter((p) => p.startsWith(prefix))
        .sort();
    },
    async read(path) {
      try {
        return await readFile(join(root, path), "utf8");
      } catch {
        throw new NotFoundError(path);
      }
    },
  };
}
