import { execFile } from "node:child_process";
import type { Level } from "../core/privacy.js";
import type { Deps } from "../cli/io.js";
import { logError, logPath } from "../diagnostics/log.js";
import { CLIENTS, type Client, type ClientEnv, type ClientId } from "./clients.js";

export const MANUAL_URL = "https://github.com/oluul/bragbook-mcp#add-it-to-other-ai-tools";
export const MCP_JSON = { mcpServers: { bragbook: { command: "npx", args: ["-y", "bragbook-mcp"] } } };

export interface ToolOptions {
  level?: Level;
  only?: ClientId[];
  yes?: boolean;
}

export interface ToolState {
  client: Client;
  detected: boolean;
  installed: boolean;
  /** Installed but different from what we'd write now (e.g. npx moved after a Node.js upgrade). */
  outdated: boolean;
}

/** Client CLIs (claude, codex) can be slow on a cold start; on Windows they are often .cmd shims that need a shell. */
export function toolRunnerOptions(platform: NodeJS.Platform) {
  return { timeout: 30_000, shell: platform === "win32", windowsHide: true };
}

export function runTool(cmd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, toolRunnerOptions(process.platform), (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
  });
}

export function clientEnv(d: Deps): ClientEnv {
  return { home: d.home, platform: d.platform, env: d.env, execPath: d.execPath, exists: d.exists, run: d.runTool ?? d.exec };
}

const clientsOf = (d: Deps, only?: ClientId[]) => (d.clients ?? CLIENTS).filter((c) => !only || only.includes(c.id));

export async function toolStates(e: ClientEnv, clients: Client[], level?: Level): Promise<ToolState[]> {
  const out: ToolState[] = [];
  for (const client of clients) {
    const detected = await client.detect(e).catch(() => false);
    const installed = detected ? await client.has(e, level).catch(() => false) : false;
    const outdated = installed && client.isCurrent ? !(await client.isCurrent(e, level).catch(() => true)) : false;
    out.push({ client, detected, installed, outdated });
  }
  return out;
}

const yes = (a: string) => ["", "y", "yes"].includes(a.trim().toLowerCase());

export function printManual(d: Deps): void {
  d.io.print("To add it by hand:");
  d.io.print("  Claude Code:  claude mcp add -s user bragbook -- npx -y bragbook-mcp");
  d.io.print("  Other tools:  " + JSON.stringify(MCP_JSON));
  d.io.print(`  More tools and details: ${MANUAL_URL}`);
}

function pad(states: ToolState[]): (name: string) => string {
  const w = Math.max(...states.map((s) => s.client.name.length));
  return (name) => name.padEnd(w + 2);
}

/** Show each detected tool, ask once, add bragbook to the ones without it. */
export async function addToTools(d: Deps, o: ToolOptions = {}): Promise<{ found: number; added: number }> {
  const { io } = d;
  const e = clientEnv(d);
  const states = (await toolStates(e, clientsOf(d, o.only), o.level)).filter((s) => s.detected);
  if (states.length === 0) {
    io.print("No supported AI tools found on this computer.");
    printManual(d);
    return { found: 0, added: 0 };
  }
  const col = pad(states);
  io.print("AI tools on this computer:");
  for (const s of states) {
    const [mark, text] = !s.installed ? ["+", "found, not added yet"] : s.outdated ? ["↻", "needs an update (e.g. after a Node.js upgrade)"] : ["✓", "already added"];
    io.print(`  ${mark} ${col(s.client.name)}${text}`);
  }
  const todo = states.filter((s) => !s.installed || s.outdated);
  if (todo.length === 0) {
    io.print("bragbook is already added to every AI tool found.");
    return { found: states.length, added: 0 };
  }
  const names = todo.map((s) => s.client.name).join(", ");
  const question = todo.some((s) => s.outdated) ? `Add or update bragbook in ${names}? [Y/n] ` : `Add bragbook to ${names}? [Y/n] `;
  if (!o.yes && !yes(await io.ask(question))) {
    io.print("Nothing changed.");
    printManual(d);
    return { found: states.length, added: 0 };
  }
  let added = 0;
  for (const s of todo) {
    const r = await s.client.add(e, o.level).catch((err: unknown) => ({ ok: false, message: String(err), manual: undefined }));
    if (r.ok) {
      added++;
      io.print(`  ✓ ${col(s.client.name)}${r.message}${s.client.restart ? ` — ${s.client.restart}` : ""}`);
    } else {
      await logError(logPath(d.configPath), `install:${s.client.id}`, new Error(r.message));
      io.print(`  ✗ ${col(s.client.name)}${r.message}`);
      if (r.manual) for (const line of r.manual.split("\n")) io.print(`    ${line}`);
    }
  }
  return { found: states.length, added };
}

/** Remove bragbook from every tool that has it, after one confirmation. */
export async function removeFromTools(d: Deps, o: ToolOptions = {}): Promise<void> {
  const { io } = d;
  const e = clientEnv(d);
  const states = (await toolStates(e, clientsOf(d, o.only), o.level)).filter((s) => s.installed);
  if (states.length === 0) {
    io.print("bragbook isn't added to any AI tool found.");
    return;
  }
  if (!o.yes && !yes(await io.ask(`Remove bragbook from ${states.map((s) => s.client.name).join(", ")}? [Y/n] `))) {
    io.print("Nothing changed.");
    return;
  }
  const col = pad(states);
  for (const s of states) {
    const r = await s.client.remove(e, o.level).catch((err: unknown) => ({ ok: false, message: err instanceof Error ? err.message : String(err), manual: undefined }));
    if (!r.ok) await logError(logPath(d.configPath), `uninstall:${s.client.id}`, new Error(r.message));
    io.print(`  ${r.ok ? "✓" : "✗"} ${col(s.client.name)}${r.message}`);
    if (r.manual) for (const line of r.manual.split("\n")) io.print(`    ${line}`);
  }
}

/** Lines for `status`, plus a hint when a detected tool lacks bragbook. */
export async function printToolStatus(d: Deps): Promise<void> {
  const states = (await toolStates(clientEnv(d), clientsOf(d))).filter((s) => s.detected);
  if (states.length === 0) return;
  const col = pad(states);
  d.io.print("AI tools:");
  for (const s of states) d.io.print(`  ${col(s.client.name)}${s.installed ? "bragbook added" : "not added"}`);
  const missing = states.filter((s) => !s.installed);
  if (missing.length) d.io.print(`Run \`npx bragbook-mcp install\` to add bragbook to ${missing.map((s) => s.client.name).join(", ")}.`);
}

export async function anyInstalled(d: Deps): Promise<boolean> {
  return (await toolStates(clientEnv(d), clientsOf(d))).some((s) => s.installed);
}
