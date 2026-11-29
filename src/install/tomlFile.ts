import { readText, safeWrite, type EditResult } from "./jsonFile.js";
import type { Launch } from "./launch.js";

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const tomlString = (s: string) => JSON.stringify(s);

/** Our server as TOML tables: `[mcp_servers.<name>]` and, if there is env, `[mcp_servers.<name>.env]`. */
export function renderTomlServer(name: string, l: Launch): string {
  let out = `[mcp_servers.${name}]\ncommand = ${tomlString(l.command)}\nargs = [${l.args.map(tomlString).join(", ")}]\n`;
  if (l.env && Object.keys(l.env).length > 0) {
    out += `\n[mcp_servers.${name}.env]\n` + Object.entries(l.env).map(([k, v]) => `${k} = ${tomlString(v)}\n`).join("");
  }
  return out;
}

const headerName = (line: string): string | null => {
  const m = /^\s*\[\[?\s*([^\]]+?)\s*\]\]?\s*(#.*)?$/.exec(line);
  return m ? m[1].replace(/"/g, "").replace(/\s*\.\s*/g, ".") : null;
};

/** True when our name is defined in a way we don't rewrite (dotted keys or an inline table). */
function definedOtherwise(lines: string[], name: string): boolean {
  let table = "";
  for (const line of lines) {
    const h = headerName(line);
    if (h !== null) {
      table = h;
      continue;
    }
    if (table === "" && new RegExp(`^\\s*mcp_servers\\.${esc(name)}\\s*[.=]`).test(line)) return true;
    if (table === "mcp_servers" && new RegExp(`^\\s*"?${esc(name)}"?\\s*[.=]`).test(line)) return true;
  }
  return false;
}

function isOurs(table: string, name: string): boolean {
  return table === `mcp_servers.${name}` || table.startsWith(`mcp_servers.${name}.`);
}

/** Remove our tables. Returns null if our name is defined in a form we don't rewrite. */
export function removeTomlServer(text: string, name: string): string | null {
  const lines = text.split("\n");
  if (definedOtherwise(lines, name)) return null;
  const kept: string[] = [];
  let skipping = false;
  let removed = false;
  for (const line of lines) {
    const h = headerName(line);
    if (h !== null) skipping = isOurs(h, name);
    if (skipping) removed = true;
    else kept.push(line);
  }
  if (!removed) return text;
  const out = kept.join("\n").replace(/\n+$/, "");
  return out === "" ? "" : out + "\n";
}

/** Replace (or append) our server. Returns null if our name is defined in a form we don't rewrite. */
export function setTomlServer(text: string, name: string, l: Launch): string | null {
  const base = removeTomlServer(text, name);
  if (base === null) return null;
  const block = renderTomlServer(name, l);
  return base.trim() === "" ? block : base.replace(/\n*$/, "\n") + "\n" + block;
}

export function hasTomlServer(text: string, name: string): boolean {
  return text.split("\n").some((line) => {
    const h = headerName(line);
    return h !== null && isOurs(h, name);
  }) || definedOtherwise(text.split("\n"), name);
}

export async function upsertToml(file: string, name: string, l: Launch): Promise<EditResult> {
  const text = await readText(file);
  const next = setTomlServer(text ?? "", name, l);
  if (next === null) return { status: "unreadable", file, error: `"${name}" is defined in a form bragbook-mcp doesn't edit` };
  if (text !== null && next === text) return { status: "unchanged", file };
  const had = text !== null && hasTomlServer(text, name);
  const backup = await safeWrite(file, next);
  return { status: had ? "updated" : "added", file, ...(backup ? { backup } : {}) };
}

export async function removeToml(file: string, name: string): Promise<EditResult> {
  const text = await readText(file);
  if (text === null) return { status: "absent", file };
  const next = removeTomlServer(text, name);
  if (next === null) return { status: "unreadable", file, error: `"${name}" is defined in a form bragbook-mcp doesn't edit` };
  if (next === text) return { status: "absent", file };
  const backup = await safeWrite(file, next);
  return { status: "removed", file, ...(backup ? { backup } : {}) };
}
