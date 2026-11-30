import { loadConfig } from "../auth/config.js";
import { addToTools, removeFromTools, type ToolOptions } from "../install/index.js";
import type { Deps } from "./io.js";

function needsTerminal(deps: Deps, o: ToolOptions, cmd: string): boolean {
  if (deps.io.isTTY || o.yes) return false;
  deps.io.print(`${cmd} needs an interactive terminal, or --yes to go ahead without asking.`);
  return true;
}

export async function installCommand(deps: Deps, o: ToolOptions): Promise<number> {
  if (needsTerminal(deps, o, "install")) return 1;
  if (!(await loadConfig(deps.configPath).catch(() => null)) && !o.yes) {
    deps.io.print("Not set up yet. Run `npx bragbook-mcp setup` first.");
    return 1;
  }
  await addToTools(deps, o);
  return 0;
}

export async function uninstallCommand(deps: Deps, o: ToolOptions): Promise<number> {
  if (needsTerminal(deps, o, "uninstall")) return 1;
  await removeFromTools(deps, o);
  return 0;
}
