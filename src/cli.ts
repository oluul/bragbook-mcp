#!/usr/bin/env node
import { main } from "./cli/main.js";

main(process.argv.slice(2)).then(
  (code) => {
    if (code !== 0) process.exitCode = code;
  },
  (e) => {
    process.stderr.write(`bragbook-mcp: ${e instanceof Error ? e.message : String(e)}\n`);
    process.exitCode = 1;
  },
);
