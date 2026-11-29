import { parseArgs } from "node:util";
import { configPath } from "../auth/config.js";
import { CLIENT_ID } from "../auth/device.js";
import { execText } from "../auth/resolve.js";
import type { Level } from "../core/privacy.js";
import { VERSION } from "../version.js";
import { terminalIo, type Deps } from "./io.js";
import { logout } from "./logout.js";
import { serve } from "./serve.js";
import { setup } from "./setup.js";
import { status } from "./status.js";

export type { Deps } from "./io.js";

const HELP = `bragbook-mcp ${VERSION} — read-only MCP server for a bragbook career library on GitHub

Usage:
  npx bragbook-mcp setup     Sign in with GitHub, pick your library repository and access level
  npx bragbook-mcp           Run the MCP server (stdio); this is what MCP clients start
  npx bragbook-mcp status    Show sign-in, repository and access level
  npx bragbook-mcp logout    Remove the saved sign-in and settings

Options:
  --repo <owner/name>        Use this repository instead of the saved one
  --level <public|full>      Use this access level instead of the saved one
  -h, --help                 Show this help
  -v, --version              Show the version`;

export function defaultDeps(): Deps {
  return {
    io: terminalIo(),
    fetch,
    env: process.env,
    configPath: configPath(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    now: Date.now,
    exec: execText,
    clientId: CLIENT_ID,
  };
}

export async function main(argv: string[], partial: Partial<Deps> = {}): Promise<number> {
  const deps = { ...defaultDeps(), ...partial };
  const { io } = deps;
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: { repo: { type: "string" }, level: { type: "string" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "v" } },
    });
  } catch (e) {
    io.print(`${(e as Error).message}\n\n${HELP}`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) return io.print(HELP), 0;
  if (values.version) return io.print(VERSION), 0;
  if (values.level !== undefined && values.level !== "public" && values.level !== "full") {
    io.print("--level must be public or full");
    return 2;
  }
  if (values.repo !== undefined && !/^[\w.-]+\/[\w.-]+$/.test(values.repo)) {
    io.print("--repo must look like owner/name");
    return 2;
  }
  const overrides = { repo: values.repo, level: values.level as Level | undefined };
  switch (positionals[0]) {
    case undefined:
    case "serve":
      return serve(deps, overrides);
    case "setup":
      return setup(deps);
    case "status":
      return status(deps, overrides);
    case "logout":
      return logout(deps);
    default:
      io.print(`Unknown command: ${positionals[0]}\n\n${HELP}`);
      return 2;
  }
}
