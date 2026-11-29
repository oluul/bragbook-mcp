import { randomUUID } from "node:crypto";
import { access, chmod, copyFile, mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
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

/**
 * Write atomically, keeping the file's mode. Symlinks are followed, so a linked
 * config (e.g. from a dotfiles repo) keeps its link and the target is edited.
 * The first time, the existing file is copied to `<file>.bragbook-mcp.bak`; later writes keep that original backup.
 * Returns the backup path when one exists.
 */
export async function safeWrite(file: string, text: string): Promise<string | undefined> {
  const target = await realpath(file).catch(() => file);
  await mkdir(dirname(target), { recursive: true });
  let backup: string | undefined;
  let mode: number | undefined;
  try {
    mode = (await stat(target)).mode & 0o777;
    backup = `${file}.bragbook-mcp.bak`;
    const exists = await access(backup).then(() => true, () => false);
    if (!exists) await copyFile(target, backup);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  const tmp = `${target}.${randomUUID().slice(0, 8)}.tmp`;
  try {
    await writeFile(tmp, text, mode === undefined ? undefined : { mode });
    if (mode !== undefined) await chmod(tmp, mode);
    await rename(tmp, target);
  } catch (e) {
    await rm(tmp, { force: true });
    throw e;
  }
  return backup;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

const BOM = "\uFEFF";

async function load(file: string): Promise<{ data: Obj | null; exists: boolean; bom: boolean; error?: string }> {
  const raw = await readText(file);
  if (raw === null) return { data: {}, exists: false, bom: false };
  const bom = raw.startsWith(BOM);
  const text = bom ? raw.slice(1) : raw;
  try {
    const data: unknown = text.trim() === "" ? {} : JSON.parse(text);
    return isObj(data) ? { data, exists: true, bom } : { data: null, exists: true, bom, error: "not a JSON object" };
  } catch (e) {
    return { data: null, exists: true, bom, error: (e as Error).message };
  }
}

const serialize = (data: Obj, bom: boolean) => (bom ? BOM : "") + JSON.stringify(data, null, 2) + "\n";

/** The value at `keyPath`, or undefined (also for unreadable files). */
export async function getJson(file: string, keyPath: string[]): Promise<unknown> {
  let node: unknown = (await load(file)).data;
  for (const key of keyPath) node = isObj(node) ? node[key] : undefined;
  return node;
}

/** Set `keyPath` to `value`, touching nothing else. Unparseable files are left alone. */
export async function upsertJson(file: string, keyPath: string[], value: unknown): Promise<EditResult> {
  const { data, error, bom } = await load(file);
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
  const backup = await safeWrite(file, serialize(data, bom));
  return { status: had ? "updated" : "added", file, ...(backup ? { backup } : {}) };
}

export async function removeJson(file: string, keyPath: string[]): Promise<EditResult> {
  const { data, exists, error, bom } = await load(file);
  if (!data) return { status: "unreadable", file, error };
  if (!exists) return { status: "absent", file };
  let node: unknown = data;
  for (const key of keyPath.slice(0, -1)) node = isObj(node) ? node[key] : undefined;
  const last = keyPath[keyPath.length - 1];
  if (!isObj(node) || !(last in node)) return { status: "absent", file };
  delete node[last];
  const backup = await safeWrite(file, serialize(data, bom));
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
