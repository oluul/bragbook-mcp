import { existsSync, mkdirSync } from "node:fs";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ClientEnv } from "../../src/install/clients.js";

export interface FakeRun {
  (cmd: string, args: string[]): Promise<string>;
  calls: [string, string[]][];
}

/** run() that resolves/rejects by the longest matching "cmd arg…" prefix; unknown commands reject (not installed). */
export function fakeRun(table: Record<string, string | Error> = {}): FakeRun {
  const f = (async (cmd: string, args: string[]) => {
    f.calls.push([cmd, args]);
    const line = [cmd, ...args].join(" ");
    const key = Object.keys(table).filter((k) => line === k || line.startsWith(k + " ")).sort((a, b) => b.length - a.length)[0];
    if (key === undefined) throw Object.assign(new Error(`spawn ${cmd} ENOENT`), { code: "ENOENT" });
    const v = table[key];
    if (v instanceof Error) throw v;
    return v;
  }) as FakeRun;
  f.calls = [];
  return f;
}

export function tempHome(): string {
  return mkdtempSync(join(tmpdir(), "bbmcp-home-"));
}

export function mkdirp(...parts: string[]): void {
  mkdirSync(join(...parts), { recursive: true });
}

export function clientEnv(o: Partial<ClientEnv> & { home: string }): ClientEnv {
  return {
    platform: "darwin",
    env: {},
    execPath: "/opt/node/bin/node",
    exists: (p) => p === "/opt/node/bin/npx" || existsSync(p),
    run: fakeRun(),
    ...o,
  };
}
