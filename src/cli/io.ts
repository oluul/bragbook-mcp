import { spawn } from "node:child_process";
import { createInterface } from "node:readline/promises";
import type { Client } from "../install/clients.js";

export interface Io {
  print(s: string): void;
  ask(question: string): Promise<string>;
  openUrl(url: string): Promise<void>;
  isTTY: boolean;
}

export interface Deps {
  io: Io;
  fetch: typeof fetch;
  env: Record<string, string | undefined>;
  configPath: string;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  exec: (cmd: string, args: string[]) => Promise<string>;
  clientId: string;
  home: string;
  platform: NodeJS.Platform;
  execPath: string;
  exists: (p: string) => boolean;
  /** AI tool adapters; defaults to all supported tools. */
  clients?: Client[];
  /** Runs AI tools' own CLIs (claude, codex); defaults to a 30 s timeout, shell on Windows. */
  runTool?: (cmd: string, args: string[]) => Promise<string>;
}

/** Best-effort: open a URL in the default browser. The URL is always printed too. */
export async function openInBrowser(url: string): Promise<void> {
  const [cmd, args] =
    process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", '""', url]] : ["xdg-open", [url]];
  try {
    const child = spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true });
    child.on("error", () => {});
    child.unref();
  } catch {
    // no browser available; the user can open the printed URL
  }
}

/** Terminal Io for setup/status/logout/help. `serve` never uses it, so stdout stays protocol-only there. */
export function terminalIo(): Io {
  return {
    print: (s) => process.stdout.write(s + "\n"),
    ask: async (q) => {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      try {
        return await rl.question(q);
      } finally {
        rl.close();
      }
    },
    openUrl: openInBrowser,
    isTTY: Boolean(process.stdin.isTTY),
  };
}
