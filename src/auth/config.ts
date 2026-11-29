import { randomUUID } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import type { Level } from "../core/privacy.js";

export interface SavedAuth {
  token: string;
  expires_at?: string;
  refresh_token?: string;
  refresh_expires_at?: string;
  login?: string;
}

export interface Config {
  version: 1;
  repo?: string;
  level?: Level;
  auth?: SavedAuth;
}

/** Where setup stores the repository, level and sign-in. */
export function configPath(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform, home = homedir()): string {
  const base = platform === "win32" ? env.APPDATA ?? join(home, "AppData", "Roaming") : env.XDG_CONFIG_HOME || join(home, ".config");
  return join(base, "bragbook-mcp", "config.json");
}

export async function loadConfig(path = configPath()): Promise<Config | null> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as Config;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`Could not read ${path}: ${(e as Error).message}`);
  }
}

/** Write atomically; directory 700, file 600 (it holds a GitHub token). */
export async function saveConfig(config: Config, path = configPath()): Promise<void> {
  const dir = dirname(path);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  await chmod(dir, 0o700);
  const tmp = `${path}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  await writeFile(tmp, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  await rename(tmp, path);
}

export async function deleteConfig(path = configPath()): Promise<boolean> {
  try {
    await rm(path);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw e;
  }
}
