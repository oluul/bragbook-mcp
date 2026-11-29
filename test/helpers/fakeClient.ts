import type { Client, ClientId, Outcome } from "../../src/install/clients.js";
import type { Level } from "../../src/core/privacy.js";
import { entryName } from "../../src/install/launch.js";

export interface FakeClientState {
  detected?: boolean;
  installed?: boolean | string[];
  fail?: boolean;
}

/** In-memory client: tracks which entry names are installed. */
export function fakeClients(spec: Partial<Record<ClientId, FakeClientState>>, names: Partial<Record<ClientId, string>> = {}) {
  const installed = new Map<ClientId, Set<string>>();
  const clients: Client[] = Object.entries(spec).map(([id, st]) => {
    const cid = id as ClientId;
    const set = new Set<string>(st!.installed === true ? ["bragbook"] : Array.isArray(st!.installed) ? st!.installed : []);
    installed.set(cid, set);
    const name = names[cid] ?? { "claude-code": "Claude Code", codex: "Codex (CLI, app, IDE)", cursor: "Cursor", "claude-desktop": "Claude Desktop" }[cid as string] ?? cid;
    return {
      id: cid,
      name,
      restart: cid === "cursor" ? "restart Cursor" : undefined,
      detect: async () => st!.detected ?? true,
      has: async (_e, level?: Level) => set.has(entryName(level)),
      add: async (_e, level?: Level): Promise<Outcome> => {
        if (st!.fail) return { ok: false, message: "claude mcp add failed: boom", manual: "claude mcp add -s user bragbook -- npx -y bragbook-mcp" };
        set.add(entryName(level));
        return { ok: true, message: "added" };
      },
      remove: async (_e, level?: Level): Promise<Outcome> => {
        set.delete(entryName(level));
        return { ok: true, message: "removed" };
      },
    };
  });
  return { clients, isInstalled: (id: ClientId, name = "bragbook") => installed.get(id)?.has(name) ?? false };
}
