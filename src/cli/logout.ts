import { deleteConfig } from "../auth/config.js";
import { anyInstalled } from "../install/index.js";
import type { Deps } from "./io.js";

export async function logout(deps: Deps): Promise<number> {
  const removed = await deleteConfig(deps.configPath);
  deps.io.print(removed ? `Signed out and removed ${deps.configPath}.` : `Nothing to remove at ${deps.configPath}.`);
  deps.io.print("To revoke the app's access too, visit https://github.com/settings/apps/authorizations");
  if (await anyInstalled(deps)) deps.io.print("bragbook is still listed in your AI tools; run `npx bragbook-mcp uninstall` to remove it.");
  return 0;
}
