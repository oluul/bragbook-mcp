import { expect, test } from "vitest";
import { getProfile } from "../src/core/profile.js";
import { listProjects } from "../src/core/projects.js";
import { search } from "../src/core/search.js";
import { full, pub } from "./helpers/fixture.js";

test("projects filter by skill (case-insensitive) and respect level", async () => {
  expect(listProjects(await full.docs(), { skill: "kafka" }).map((p) => p.file)).toEqual(["data/projects/secret.md"]);
  expect(listProjects(await pub.docs(), { skill: "kafka" })).toEqual([]);
});

test("projects filter by company name or slug, with summary", async () => {
  expect(listProjects(await pub.docs(), { company: "星河" })[0]).toEqual({
    name: "设计系统建设", company: "星河科技", start: "2023-03", end: "2023-12", role: "核心开发",
    tech: ["React", "TypeScript", "Storybook"], summary: "为多条产品线建设统一的 React 组件库。",
    file: "data/projects/design-system.md" });
  expect(listProjects(await full.docs(), { company: "galaxy-tech" }).map((p) => p.name)).toEqual(["秘密项目", "设计系统建设"]);
});

test("projects keyword matches body, tags match skill", async () => {
  expect(listProjects(await full.docs(), { keyword: "产品线" }).map((p) => p.name)).toEqual(["设计系统建设"]);
  expect(listProjects(await full.docs(), { skill: "组件库" }).map((p) => p.name)).toEqual(["设计系统建设"]);
  expect(listProjects(await full.docs(), {}).length).toBe(4);
});

test("search is filtered and CJK-aware", async () => {
  const hits = search(await full.docs(), "Kafka 消息");
  expect(hits[0]).toMatchObject({ file: "data/projects/secret.md", section: "一句话概述" });
  expect(hits[0].snippet).toContain("Kafka 消息总线");
  expect(search(await pub.docs(), "kafka")).toEqual([]);
  expect(search(await pub.docs(), "某银行")).toEqual([]);
  expect(search(await full.docs(), "某银行")[0].file).toBe("data/projects/design-system.md");
  expect(search(await full.docs(), "")).toEqual([]);
  expect(search(await full.docs(), "   ")).toEqual([]);
});

test("search snippet is trimmed and limit is clamped", async () => {
  const docs = [{ path: "data/a.md", frontMatter: {}, body: "", sections: [{ heading: "H", level: 2, text: "x".repeat(200) + " needle " + "y".repeat(200) }] }];
  const [h] = search(docs, "NEEDLE");
  expect(h.snippet.startsWith("…") && h.snippet.endsWith("…")).toBe(true);
  expect(h.snippet.length).toBeLessThanOrEqual(60 * 2 + "needle".length + 2);
  expect(search(await full.docs(), "的", 0).length).toBe(1);
  expect(search(await full.docs(), "的", 999).length).toBeLessThanOrEqual(50);
});

test("profile basics accept both colons; private email hidden at public", async () => {
  const p = getProfile(await pub.docs())!;
  expect(p.file).toBe("data/profile.md");
  expect(p.basics).toEqual({ 姓名: "林舟（Zhou Lin）", 所在地: "杭州" });
  expect(p.sections).toEqual({ 基本信息: expect.any(String), 职业定位: "前端工程师，专注设计系统与组件库。" });
  expect(getProfile(await full.docs())!.basics.邮箱).toBe("zhou@example.com");
  expect(getProfile([])).toBeNull();
});
