import { existsSync } from "node:fs";
import { chmod, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, expect, test } from "vitest";
import { hasJson, removeJson, upsertJson } from "../src/install/jsonFile.js";
import { desktopLaunch, entryName, serverArgs, terminalLaunch } from "../src/install/launch.js";

let tmp: string;
let f: string;
beforeEach(async () => {
  tmp = await mkdtemp(join(tmpdir(), "bbmcp-inst-"));
  f = join(tmp, "a", "mcp.json");
});

test("upsertJson creates, keeps other servers, backs up, is idempotent", async () => {
  expect((await upsertJson(f, ["mcpServers", "bragbook"], { command: "npx" })).status).toBe("added");
  expect(JSON.parse(await readFile(f, "utf8"))).toEqual({ mcpServers: { bragbook: { command: "npx" } } });
  await writeFile(f, JSON.stringify({ theme: "dark", mcpServers: { other: { command: "x" } } }));
  const r = await upsertJson(f, ["mcpServers", "bragbook"], { command: "npx" });
  expect(r).toMatchObject({ status: "added", backup: f + ".bragbook-mcp.bak", file: f });
  expect(JSON.parse(await readFile(f, "utf8"))).toEqual({ theme: "dark", mcpServers: { other: { command: "x" }, bragbook: { command: "npx" } } });
  expect(JSON.parse(await readFile(f + ".bragbook-mcp.bak", "utf8"))).toEqual({ theme: "dark", mcpServers: { other: { command: "x" } } });
  expect((await upsertJson(f, ["mcpServers", "bragbook"], { command: "npx" })).status).toBe("unchanged");
  expect((await upsertJson(f, ["mcpServers", "bragbook"], { command: "/x/npx" })).status).toBe("updated");
  expect(await hasJson(f, ["mcpServers", "bragbook"])).toBe(true);
  expect(await hasJson(f, ["mcpServers", "nope"])).toBe(false);
});

test("JSONC with comments is left byte-for-byte and reported", async () => {
  await upsertJson(f, ["x"], 1); // creates dir
  const text = '{\n  // my servers\n  "mcpServers": {},\n}\n';
  await writeFile(f, text);
  const r = await upsertJson(f, ["mcpServers", "bragbook"], {});
  expect(r.status).toBe("unreadable");
  expect(r.error).toBeTruthy();
  expect(await readFile(f, "utf8")).toBe(text);
  expect(existsSync(f + ".bragbook-mcp.bak")).toBe(false);
  expect((await removeJson(f, ["mcpServers", "bragbook"])).status).toBe("unreadable");
});

test("a non-object on the key path is unreadable", async () => {
  await upsertJson(f, ["mcpServers"], []);
  expect((await upsertJson(f, ["mcpServers", "bragbook"], {})).status).toBe("unreadable");
});

test("removeJson removes only ours", async () => {
  await upsertJson(f, ["mcpServers", "other"], { command: "x" });
  await upsertJson(f, ["mcpServers", "bragbook"], { command: "npx" });
  expect((await removeJson(f, ["mcpServers", "bragbook"])).status).toBe("removed");
  expect(JSON.parse(await readFile(f, "utf8"))).toEqual({ mcpServers: { other: { command: "x" } } });
  expect((await removeJson(f, ["mcpServers", "bragbook"])).status).toBe("absent");
  expect((await removeJson(join(tmp, "missing.json"), ["a"])).status).toBe("absent");
});

test("file mode is preserved", async () => {
  await upsertJson(f, ["a"], 1);
  await chmod(f, 0o600);
  await upsertJson(f, ["a"], 2);
  expect((await stat(f)).mode & 0o777).toBe(0o600);
});

test("desktopLaunch uses absolute npx and PATH when npx sits next to node", () => {
  const l = desktopLaunch(undefined, { execPath: "/Users/u/.nvm/versions/node/v22/bin/node", platform: "darwin", exists: () => true });
  expect(l).toEqual({ command: "/Users/u/.nvm/versions/node/v22/bin/npx", args: ["-y", "bragbook-mcp"],
    env: { PATH: "/Users/u/.nvm/versions/node/v22/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin" } });
  expect(desktopLaunch("public", { execPath: "/n/node", platform: "linux", exists: () => false }))
    .toEqual({ command: "npx", args: ["-y", "bragbook-mcp", "--level", "public"] });
  const w = desktopLaunch(undefined, { execPath: "C:\\node\\node.exe", platform: "win32", exists: () => true });
  expect(w.command).toBe("C:\\node\\npx.cmd");
  expect(w.env!.PATH).toBe("C:\\node;C:\\Windows\\System32;C:\\Windows");
});

test("entry names and args", () => {
  expect(entryName()).toBe("bragbook");
  expect(entryName("full")).toBe("bragbook");
  expect(entryName("public")).toBe("bragbook-public");
  expect(serverArgs("public")).toEqual(["-y", "bragbook-mcp", "--level", "public"]);
  expect(terminalLaunch()).toEqual({ command: "npx", args: ["-y", "bragbook-mcp"] });
});
