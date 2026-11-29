import { posix, win32 } from "node:path";
import type { Level } from "../core/privacy.js";

export interface Launch {
  command: string;
  args: string[];
  env?: Record<string, string>;
}

/** `bragbook` for the default entry (follows the saved level), `bragbook-public` for a public-only entry. */
export function entryName(level?: Level): "bragbook" | "bragbook-public" {
  return level === "public" ? "bragbook-public" : "bragbook";
}

export function serverArgs(level?: Level): string[] {
  return ["-y", "bragbook-mcp", ...(level === "public" ? ["--level", "public"] : [])];
}

/** For tools started from a terminal, which see the shell's PATH. */
export function terminalLaunch(level?: Level): Launch {
  return { command: "npx", args: serverArgs(level) };
}

const STANDARD_PATH: Partial<Record<NodeJS.Platform, string[]>> = {
  darwin: ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"],
  linux: ["/usr/local/bin", "/usr/bin", "/bin"],
  win32: ["C:\\Windows\\System32", "C:\\Windows"],
};

/**
 * For desktop apps, which often don't see the shell's PATH (nvm, Homebrew):
 * the absolute npx next to the Node.js running setup, plus a PATH that finds node.
 */
export function desktopLaunch(level: Level | undefined, o: { execPath: string; platform: NodeJS.Platform; exists: (p: string) => boolean }): Launch {
  const path = o.platform === "win32" ? win32 : posix;
  const dir = path.dirname(o.execPath);
  const npx = path.join(dir, o.platform === "win32" ? "npx.cmd" : "npx");
  if (!o.exists(npx)) return terminalLaunch(level);
  const PATH = [dir, ...(STANDARD_PATH[o.platform] ?? STANDARD_PATH.linux!)].join(o.platform === "win32" ? ";" : ":");
  return { command: npx, args: serverArgs(level), env: { PATH } };
}
