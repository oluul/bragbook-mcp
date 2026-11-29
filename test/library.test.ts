import { expect, test } from "vitest";
import { full, pub } from "./helpers/fixture.js";

test("public sees only public-ok files under data/", async () => {
  const paths = (await pub.docs()).map((d) => d.path);
  expect(paths).toContain("data/projects/design-system.md");
  for (const p of ["data/projects/secret.md", "data/projects/side.md", "data/projects/broken.md",
                   "data/experiences/stealth.md", "data/open-questions.md"]) expect(paths).not.toContain(p);
  expect(paths.every((p) => p.startsWith("data/") && p.endsWith(".md"))).toBe(true);
});

test("full sees all data files, never inbox/memory/mentor/.bragbook or non-md", async () => {
  const paths = (await full.docs()).map((d) => d.path);
  expect(paths).toContain("data/projects/broken.md");
  expect(paths).toContain("data/projects/secret.md");
  expect(paths.some((p) => /^(inbox|memory|mentor|\.bragbook)\//.test(p))).toBe(false);
  expect(paths).not.toContain("data/notes.txt");
  for (const d of await full.docs()) expect(d.body).not.toContain("NEVER-RETURN");
});

test("private blocks removed at public, kept at full; mentor and comments always removed", async () => {
  const p = (await pub.get("data/projects/design-system.md"))!.body;
  const f = (await full.get("data/projects/design-system.md"))!.body;
  expect(p).not.toContain("某银行");
  expect(f).toContain("某银行");
  expect(p).toContain("各产品线组件不统一");
  for (const b of [p, f]) {
    expect(b).not.toContain("[!mentor]");
    expect(b).not.toContain("理由");
    expect(b).not.toContain("<!--");
  }
});

test("unclosed private block removes the rest at public", async () => {
  const b = (await pub.get("data/achievements.md"))!.body;
  expect(b).toContain("公开成果");
  expect(b).not.toContain("秘密成果");
});

test("lines linking to invisible docs are removed at public only", async () => {
  const t = (await pub.get("data/timeline.md"))!.body;
  expect(t).not.toMatch(/secret|stealth|秘密|隐身/);
  expect(t).toContain("设计系统建设");
  expect((await pub.get("data/experiences/galaxy-tech.md"))!.body).not.toContain("秘密项目");
  expect((await full.get("data/experiences/galaxy-tech.md"))!.body).toContain("秘密项目");
});

test("sources is never returned", async () => {
  for (const d of await full.docs()) expect(d.frontMatter).not.toHaveProperty("sources");
});

test("get returns undefined for invisible or unknown paths", async () => {
  expect(await pub.get("data/projects/secret.md")).toBeUndefined();
  expect(await full.get("data/nope.md")).toBeUndefined();
  expect(await full.get("memory/preferences.md")).toBeUndefined();
});
