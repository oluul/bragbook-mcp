import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { hasTomlServer, removeToml, removeTomlServer, renderTomlServer, setTomlServer, upsertToml } from "../src/install/tomlFile.js";

const L = { command: "/n/npx", args: ["-y", "bragbook-mcp"], env: { PATH: "/n:/usr/bin" } };
const BLOCK = '[mcp_servers.bragbook]\ncommand = "/n/npx"\nargs = ["-y", "bragbook-mcp"]\n\n[mcp_servers.bragbook.env]\nPATH = "/n:/usr/bin"\n';

test("render", () => {
  expect(renderTomlServer("bragbook", L)).toBe(BLOCK);
  expect(renderTomlServer("bragbook", { command: "C:\\n\\npx.cmd", args: [] })).toBe('[mcp_servers.bragbook]\ncommand = "C:\\\\n\\\\npx.cmd"\nargs = []\n');
});

test("append to a file with comments and other servers", () => {
  const before = '# my codex\nmodel = "o3"\n\n[mcp_servers.other]\ncommand = "x"\n';
  expect(setTomlServer(before, "bragbook", L)).toBe(before + "\n" + BLOCK);
  expect(setTomlServer("", "bragbook", L)).toBe(BLOCK);
  expect(setTomlServer('model = "o3"', "bragbook", L)).toBe('model = "o3"\n\n' + BLOCK);
});

test("replace our table and its env sub-table, keep what follows", () => {
  const before = '[mcp_servers.bragbook]\ncommand = "old"\n\n[mcp_servers.bragbook.env]\nPATH = "old"\n\n[mcp_servers.other]\ncommand = "x"\n';
  const after = setTomlServer(before, "bragbook", L)!;
  expect(after).toBe('[mcp_servers.other]\ncommand = "x"\n\n' + BLOCK);
  expect(setTomlServer(after, "bragbook", L)).toBe(after);
});

test("bragbook-public is separate from bragbook", () => {
  const both = setTomlServer(setTomlServer("", "bragbook", L)!, "bragbook-public", { ...L, args: [...L.args, "--level", "public"] })!;
  expect(hasTomlServer(both, "bragbook") && hasTomlServer(both, "bragbook-public")).toBe(true);
  const one = removeTomlServer(both, "bragbook-public")!;
  expect(one).toBe(BLOCK);
});

test("unrecognised definitions → null", () => {
  expect(setTomlServer('mcp_servers.bragbook.command = "x"\n', "bragbook", L)).toBeNull();
  expect(setTomlServer('[mcp_servers]\nbragbook = { command = "x" }\n', "bragbook", L)).toBeNull();
  expect(removeTomlServer('[mcp_servers]\nbragbook = { command = "x" }\n', "bragbook")).toBeNull();
  expect(setTomlServer('[mcp_servers]\nother = { command = "x" }\n', "bragbook", L)).not.toBeNull();
});

test("remove leaves other tables byte-for-byte; absent → unchanged text", () => {
  const before = '# c\n[mcp_servers.other]\ncommand = "x" # note\n\n' + BLOCK + '\n[profile.fast]\nmodel = "y"\n';
  expect(removeTomlServer(before, "bragbook")).toBe('# c\n[mcp_servers.other]\ncommand = "x" # note\n\n[profile.fast]\nmodel = "y"\n');
  expect(removeTomlServer("a = 1\n", "bragbook")).toBe("a = 1\n");
  expect(hasTomlServer(before, "bragbook")).toBe(true);
  expect(hasTomlServer("a = 1\n", "bragbook")).toBe(false);
});

test("upsertToml / removeToml on disk", async () => {
  const f = join(await mkdtemp(join(tmpdir(), "bbmcp-toml-")), ".codex", "config.toml");
  expect((await upsertToml(f, "bragbook", L)).status).toBe("added");
  expect(await readFile(f, "utf8")).toBe(BLOCK);
  expect((await upsertToml(f, "bragbook", L)).status).toBe("unchanged");
  expect((await upsertToml(f, "bragbook", { ...L, command: "npx" })).status).toBe("updated");
  expect((await removeToml(f, "bragbook")).status).toBe("removed");
  expect((await removeToml(f, "bragbook")).status).toBe("absent");
  await writeFile(f, '[mcp_servers]\nbragbook = { command = "x" }\n');
  expect((await upsertToml(f, "bragbook", L)).status).toBe("unreadable");
});
