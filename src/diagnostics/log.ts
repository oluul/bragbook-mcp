import { appendFile, readFile, rename, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import { VERSION } from "../version.js";

const MAX_BYTES = 256 * 1024;
const MAX_MESSAGE = 500;
const TOKEN = /\b(gh[opsu]_[A-Za-z0-9]{20,}|ghr_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g;
const BEARER = /Bearer\s+\S+/g;

/** The error log lives next to the config file and never leaves this computer. */
export function logPath(configPath: string): string {
  return join(dirname(configPath), "bragbook-mcp.log");
}

export function redact(s: string): string {
  return s.replace(TOKEN, "[redacted]").replace(BEARER, "[redacted]");
}

/** Append one redacted error line. Never throws: diagnostics must not break the tool. */
export async function logError(file: string, where: string, err: unknown, now = new Date()): Promise<void> {
  try {
    const e = err instanceof Error ? err : null;
    const entry: Record<string, unknown> = {
      time: now.toISOString(),
      version: VERSION,
      where,
      name: e?.name ?? typeof err,
      message: redact(e ? e.message : String(err)).slice(0, MAX_MESSAGE),
    };
    const status = (err as { status?: unknown } | null)?.status;
    if (typeof status === "number") entry.status = status;
    try {
      if ((await stat(file)).size > MAX_BYTES) await rename(file, `${file}.1`);
    } catch {
      // no log yet
    }
    await appendFile(file, JSON.stringify(entry) + "\n", { mode: 0o600 });
  } catch {
    // ignore
  }
}

export async function readRecentErrors(file: string, n = 20): Promise<Record<string, unknown>[]> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch {
    return [];
  }
  const out: Record<string, unknown>[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      out.push(JSON.parse(line) as Record<string, unknown>);
    } catch {
      // skip a damaged line
    }
  }
  return out.slice(-n);
}
