import { expect, test } from "vitest";
import { fromMonth, toMonth } from "../src/core/months.js";
import { buildTimeline } from "../src/core/timeline.js";
import { full, pub } from "./helpers/fixture.js";

const now = new Date("2026-11-15T00:00:00Z");

test("full: work, projects, education, and a 3-month gap", async () => {
  const t = buildTimeline(await full.docs(), "full", { now });
  expect(t.filter((e) => e.kind === "gap")).toEqual([{ kind: "gap", name: "gap", start: "2021-04", end: "2021-06" }]);
  expect(t).toContainEqual(expect.objectContaining({ kind: "project", name: "设计系统建设", company: "星河科技", role: "核心开发", file: "data/projects/design-system.md" }));
  expect(t).toContainEqual(expect.objectContaining({ kind: "project", name: "业余工具", company: "personal" }));
  expect(t).toContainEqual({ kind: "education", name: "示例大学", role: "软件工程 · 本科", start: "2014-09", end: "2018-06", file: "data/education.md" });
  expect(t[0]).toMatchObject({ kind: "project", name: "秘密项目", start: "2024-01" });
  expect(t.find((e) => e.kind === "work")).toMatchObject({ kind: "work", name: "星河科技", role: "前端工程师", start: "2021-07", end: "present" });
});

test("public: no gaps, no private entries", async () => {
  const t = buildTimeline(await pub.docs(), "public", { now });
  expect(t.some((e) => e.kind === "gap" || e.name === "隐身公司" || e.name === "秘密项目")).toBe(false);
  expect(t.some((e) => e.name === "阿尔法软件")).toBe(true);
});

test("range filter keeps overlaps", async () => {
  const t = buildTimeline(await full.docs(), "full", { from: "2020-06", to: "2021-03", now });
  // the 1-month hole in 2021-01 is not a gap; the 2021-04~06 gap starts after "to"
  expect(t.map((e) => e.name).sort()).toEqual(["阿尔法软件", "隐身公司"].sort());
});

test("trailing gap when the last job ended 2+ months ago", () => {
  const doc = (start: string, end: string) => ({ path: "data/experiences/x.md", frontMatter: { type: "experience", company: "X", start, end }, body: "", sections: [] });
  expect(buildTimeline([doc("2020-01", "2026-08")], "full", { now }).find((e) => e.kind === "gap"))
    .toEqual({ kind: "gap", name: "gap", start: "2026-09", end: "present" });
  expect(buildTimeline([doc("2020-01", "2026-10")], "full", { now }).some((e) => e.kind === "gap")).toBe(false);
});

test("entries without a valid start are skipped", () => {
  const d = { path: "data/experiences/y.md", frontMatter: { type: "experience", company: "Y", start: "soon" }, body: "", sections: [] };
  expect(buildTimeline([d], "full", { now })).toEqual([]);
});

test("toMonth / fromMonth", () => {
  expect(toMonth(2021, now)).toBe(2021 * 12);
  expect(toMonth("present", now)).toBe(2026 * 12 + 10);
  expect(toMonth("2023-03", now)).toBe(2023 * 12 + 2);
  expect(toMonth("soon", now)).toBeNull();
  expect(toMonth("2023-13", now)).toBeNull();
  expect(fromMonth(2023 * 12 + 2)).toBe("2023-03");
});
