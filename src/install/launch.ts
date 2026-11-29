import { posix } from "node:path";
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
};

/**
 * For desktop apps, which often don't see the shell's PATH (nvm, Homebrew):
 * the absolute npx next to the Node.js running setup, plus a PATH that finds node.
 */
export function desktopLaunch(level: Level | undefined, o: { execPath: string; platform: NodeJS.Platform; exists: (p: string) => boolean }): Launch {
  // On Windows, Node is on the system PATH and a .cmd path can't be spawned without a shell: keep plain npx.
  if (o.platform === "win32") return terminalLaunch(level);
  const dir = posix.dirname(o.execPath);
  const npx = posix.join(dir, "npx");
  if (!o.exists(npx)) return terminalLaunch(level);
  const PATH = [dir, ...(STANDARD_PATH[o.platform] ?? STANDARD_PATH.linux!)].join(":");
  return { command: npx, args: serverArgs(level), env: { PATH } };
}
