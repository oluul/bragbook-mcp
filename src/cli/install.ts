import { loadConfig } from "../auth/config.js";
import { addToTools, removeFromTools, type ToolOptions } from "../install/index.js";
import type { Deps } from "./io.js";

export async function installCommand(deps: Deps, o: ToolOptions): Promise<number> {
  if (!(await loadConfig(deps.configPath).catch(() => null)) && !o.yes) {
    deps.io.print("Not set up yet. Run `npx bragbook-mcp setup` first.");
    return 1;
  }
  await addToTools(deps, o);
  return 0;
}

export async function uninstallCommand(deps: Deps, o: ToolOptions): Promise<number> {
  await removeFromTools(deps, o);
  return 0;
}
