import { expect, test } from "vitest";
import { Library } from "../src/core/library.js";
import { filterBody } from "../src/core/privacy.js";
import { listProjects } from "../src/core/projects.js";
import { buildTimeline } from "../src/core/timeline.js";
import { fm, memSource } from "./helpers/memSource.js";

const now = new Date("2026-11-15T00:00:00Z");

test("public: experience field naming a hidden experience is dropped and not matchable", async () => {
  const lib = new Library(memSource({
    "data/experiences/stealth.md": fm({ type: "experience", company: "隐身公司", visibility: "private" }),
    "data/experiences/open.md": fm({ type: "experience", company: "公开公司", visibility: "public-ok" }),
    "data/projects/p.md": fm({ type: "project", name: "P", experience: "stealth", visibility: "public-ok" }),
    "data/projects/q.md": fm({ type: "project", name: "Q", experience: "open", visibility: "public-ok" }),
    "data/projects/r.md": fm({ type: "project", name: "R", experience: "personal", visibility: "public-ok" }),
  }), "public");
  const docs = await lib.docs();
  expect(docs.find((d) => d.path === "data/projects/p.md")!.frontMatter).not.toHaveProperty("experience");
  expect(docs.find((d) => d.path === "data/projects/q.md")!.frontMatter.experience).toBe("open");
  expect(docs.find((d) => d.path === "data/projects/r.md")!.frontMatter.experience).toBe("personal");
  expect(listProjects(docs, { company: "stealth" })).toEqual([]);
});

test("an unknown level is treated as public (fails closed)", async () => {
  const body = "A <!-- private: x -->SECRET<!-- /private -->\n[x](projects/q.md)\n";
  expect(filterBody(body, "Public" as any, new Set(), "data/a.md")).toBe("A \n");
  const lib = new Library(memSource({ "data/a.md": fm({ visibility: "private" }, "x") }), "bogus" as any);
  expect(await lib.docs()).toEqual([]);
});

test("private markers are case-insensitive", () => {
  expect(filterBody("a<!-- PRIVATE: x -->B<!-- /PRIVATE -->c", "public", new Set(), "data/a.md")).toBe("ac");
});

test("public: lines with relative links to anything not visible are removed (inbox, other paths)", () => {
  const body = "keep [ok](b.md)\n[来源](../inbox/2026-01-10-离职原因.md)\n[cfg](../.bragbook/config.md)\nweb [x](https://example.com)\n";
  expect(filterBody(body, "public", new Set(["data/b.md"]), "data/a.md")).toBe("keep [ok](b.md)\nweb [x](https://example.com)\n");
});

test("a job with no end does not create spurious gaps", () => {
  const d = (path: string, start: string, end?: string) => ({ path, frontMatter: { type: "experience", company: path, start, ...(end ? { end } : {}) }, body: "", sections: [] });
  expect(buildTimeline([d("data/experiences/a.md", "2020-01")], "full", { now }).some((e) => e.kind === "gap")).toBe(false);
  expect(buildTimeline([d("data/experiences/a.md", "2020-01"), d("data/experiences/b.md", "2022-01", "present")], "full", { now })
    .some((e) => e.kind === "gap")).toBe(false);
});
