import { randomUUID } from "node:crypto";
import { chmod, copyFile, mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { isDeepStrictEqual } from "node:util";

export type EditStatus = "added" | "updated" | "removed" | "unchanged" | "absent" | "unreadable";

export interface EditResult {
  status: EditStatus;
  file: string;
  backup?: string;
  error?: string;
}

export async function readText(file: string): Promise<string | null> {
  try {
    return await readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/** Write atomically; back up an existing file to `<file>.bragbook-mcp.bak` and keep its mode. Returns the backup path. */
export async function safeWrite(file: string, text: string): Promise<string | undefined> {
  await mkdir(dirname(file), { recursive: true });
  let backup: string | undefined;
  let mode: number | undefined;
  try {
    mode = (await stat(file)).mode & 0o777;
    backup = `${file}.bragbook-mcp.bak`;
    await copyFile(file, backup);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const tmp = `${file}.${randomUUID().slice(0, 8)}.tmp`;
  await writeFile(tmp, text, mode === undefined ? undefined : { mode });
  if (mode !== undefined) await chmod(tmp, mode);
  await rename(tmp, file);
  return backup;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

async function load(file: string): Promise<{ data: Obj | null; exists: boolean; error?: string }> {
  const text = await readText(file);
  if (text === null) return { data: {}, exists: false };
  try {
    const data: unknown = text.trim() === "" ? {} : JSON.parse(text);
    return isObj(data) ? { data, exists: true } : { data: null, exists: true, error: "not a JSON object" };
  } catch (e) {
    return { data: null, exists: true, error: (e as Error).message };
  }
}

const serialize = (data: Obj) => JSON.stringify(data, null, 2) + "\n";

/** Set `keyPath` to `value`, touching nothing else. Unparseable files are left alone. */
export async function upsertJson(file: string, keyPath: string[], value: unknown): Promise<EditResult> {
  const { data, error } = await load(file);
  if (!data) return { status: "unreadable", file, error };
  let node: Obj = data;
  for (const key of keyPath.slice(0, -1)) {
    if (node[key] === undefined) node[key] = {};
    const next = node[key];
    if (!isObj(next)) return { status: "unreadable", file, error: `"${key}" is not an object` };
    node = next;
  }
  const last = keyPath[keyPath.length - 1];
  const had = last in node;
  if (had && isDeepStrictEqual(node[last], value)) return { status: "unchanged", file };
  node[last] = value;
  const backup = await safeWrite(file, serialize(data));
  return { status: had ? "updated" : "added", file, ...(backup ? { backup } : {}) };
}

export async function removeJson(file: string, keyPath: string[]): Promise<EditResult> {
  const { data, exists, error } = await load(file);
  if (!data) return { status: "unreadable", file, error };
  if (!exists) return { status: "absent", file };
  let node: unknown = data;
  for (const key of keyPath.slice(0, -1)) node = isObj(node) ? node[key] : undefined;
  const last = keyPath[keyPath.length - 1];
  if (!isObj(node) || !(last in node)) return { status: "absent", file };
  delete node[last];
  const backup = await safeWrite(file, serialize(data));
  return { status: "removed", file, ...(backup ? { backup } : {}) };
}

export async function hasJson(file: string, keyPath: string[]): Promise<boolean> {
  const { data } = await load(file);
  let node: unknown = data;
  for (const key of keyPath) {
    if (!isObj(node) || !(key in node)) return false;
    node = node[key];
  }
  return true;
}
