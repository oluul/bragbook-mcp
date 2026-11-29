import { readText, safeWrite, type EditResult } from "./jsonFile.js";
import type { Launch } from "./launch.js";

const tomlString = (s: string) => JSON.stringify(s);
const eolOf = (text: string) => (text.includes("\r\n") ? "\r\n" : "\n");

/** Our server as TOML tables: `[mcp_servers.<name>]` and, if there is env, `[mcp_servers.<name>.env]`. */
export function renderTomlServer(name: string, l: Launch, eol = "\n"): string {
  const lines = [`[mcp_servers.${name}]`, `command = ${tomlString(l.command)}`, `args = [${l.args.map(tomlString).join(", ")}]`];
  if (l.env && Object.keys(l.env).length > 0) {
    lines.push("", `[mcp_servers.${name}.env]`, ...Object.entries(l.env).map(([k, v]) => `${k} = ${tomlString(v)}`));
  }
  return lines.join(eol) + eol;
}

/** Split a dotted key like `mcp_servers."a.b" . c` into segments, honouring quotes. */
function segments(key: string): string[] | null {
  const out: string[] = [];
  const re = /\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([A-Za-z0-9_-]+))\s*(\.|$)/y;
  let i = 0;
  while (i < key.length) {
    re.lastIndex = i;
    const m = re.exec(key);
    if (!m) return null;
    out.push(m[1] ?? m[2] ?? m[3]);
    i = re.lastIndex;
    if (m[4] === "") break;
  }
  return out;
}

interface LineInfo {
  /** Table header segments, for real header lines only. */
  header: string[] | null;
  /** Key segments of a `key = value` line (outside strings/arrays). */
  key: string[] | null;
}

/** Classify lines, ignoring header-looking lines inside multi-line strings and arrays. */
function scan(lines: string[]): LineInfo[] {
  const out: LineInfo[] = [];
  let inString: string | null = null;
  let depth = 0;
  for (const line of lines) {
    if (inString) {
      if (line.includes(inString)) inString = null;
      out.push({ header: null, key: null });
      continue;
    }
    if (depth > 0) {
      depth += (line.match(/\[/g)?.length ?? 0) - (line.match(/\]/g)?.length ?? 0);
      out.push({ header: null, key: null });
      continue;
    }
    const h = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(line);
    if (h) {
      out.push({ header: segments(h[1]), key: null });
      continue;
    }
    const kv = /^\s*((?:"(?:[^"\\]|\\.)*"|'[^']*'|[A-Za-z0-9_.\s-])+?)\s*=\s*(.*)$/.exec(line);
    if (!kv) {
      out.push({ header: null, key: null });
      continue;
    }
    const value = kv[2];
    for (const q of ['"""', "'''"]) {
      if ((value.split(q).length - 1) % 2 === 1) inString = q;
    }
    if (!inString && value.trimStart().startsWith("[")) {
      depth = (value.match(/\[/g)?.length ?? 0) - (value.match(/\]/g)?.length ?? 0);
    }
    out.push({ header: null, key: segments(kv[1]) });
  }
  return out;
}

const isOurs = (h: string[], name: string) => h.length >= 2 && h[0] === "mcp_servers" && h[1] === name;

/** True when mcp_servers / our name is defined in a way we can't safely extend (dotted keys, inline tables). */
function definedOtherwise(info: LineInfo[], name: string): boolean {
  let table: string[] = [];
  for (const { header, key } of info) {
    if (header) {
      table = header;
      continue;
    }
    if (!key) continue;
    const full = [...table, ...key];
    if (table.length === 0 && key[0] === "mcp_servers") return true;
    if (full[0] === "mcp_servers" && full[1] === name && table.length < 2) return true;
  }
  return false;
}

/** Remove our tables. Returns null if mcp_servers / our name is defined in a form we don't rewrite. */
export function removeTomlServer(text: string, name: string): string | null {
  const eol = eolOf(text);
  const lines = text.split(/\r?\n/);
  const info = scan(lines);
  if (definedOtherwise(info, name)) return null;
  const kept: string[] = [];
  let skipping = false;
  let removed = false;
  lines.forEach((line, i) => {
    if (info[i].header) skipping = isOurs(info[i].header!, name);
    if (skipping) removed = true;
    else kept.push(line);
  });
  if (!removed) return text;
  const out = kept.join(eol).replace(/(\r?\n)+$/, "");
  return out === "" ? "" : out + eol;
}

/** Replace (or append) our server. Returns null if our name is defined in a form we don't rewrite. */
export function setTomlServer(text: string, name: string, l: Launch): string | null {
  const base = removeTomlServer(text, name);
  if (base === null) return null;
  const eol = eolOf(text);
  const block = renderTomlServer(name, l, eol);
  return base.trim() === "" ? block : base.replace(/(\r?\n)*$/, eol) + eol + block;
}

export function hasTomlServer(text: string, name: string): boolean {
  const info = scan(text.split(/\r?\n/));
  return info.some((x) => x.header !== null && isOurs(x.header, name)) || definedOtherwise(info, name);
}

/** Whether our server is present exactly as `l` would render it. */
export function isTomlServerCurrent(text: string, name: string, l: Launch): boolean {
  const next = setTomlServer(text, name, l);
  return next !== null && next === text;
}

export async function upsertToml(file: string, name: string, l: Launch): Promise<EditResult> {
  const text = await readText(file);
  const next = setTomlServer(text ?? "", name, l);
  if (next === null) return { status: "unreadable", file, error: `mcp_servers is defined in a form bragbook-mcp doesn't edit` };
  if (text !== null && next === text) return { status: "unchanged", file };
  const had = text !== null && hasTomlServer(text, name);
  const backup = await safeWrite(file, next);
  return { status: had ? "updated" : "added", file, ...(backup ? { backup } : {}) };
}

export async function removeToml(file: string, name: string): Promise<EditResult> {
  const text = await readText(file);
  if (text === null) return { status: "absent", file };
  const next = removeTomlServer(text, name);
  if (next === null) return { status: "unreadable", file, error: `mcp_servers is defined in a form bragbook-mcp doesn't edit` };
  if (next === text) return { status: "absent", file };
  const backup = await safeWrite(file, next);
  return { status: "removed", file, ...(backup ? { backup } : {}) };
}
