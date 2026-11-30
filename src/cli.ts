#!/usr/bin/env node
import { configPath } from "./auth/config.js";
import { main } from "./cli/main.js";
import { logError, logPath } from "./diagnostics/log.js";

main(process.argv.slice(2)).then(
  (code) => {
    if (code !== 0) process.exitCode = code;
  },
  async (e) => {
    await logError(logPath(configPath()), "cli", e);
    process.stderr.write(`bragbook-mcp: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  },
);
