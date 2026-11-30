import { expect, test } from "vitest";
import { getProfile } from "../src/core/profile.js";
import { listProjects } from "../src/core/projects.js";
import { search } from "../src/core/search.js";
import { buildTimeline } from "../src/core/timeline.js";
import { fullEn, pubEn } from "./helpers/fixture.js";

const now = new Date("2026-11-15T00:00:00Z");

test("en: profile basics and sections keyed by English headings", async () => {
  const p = getProfile(await pubEn.docs())!;
  expect(p.basics).toEqual({ Name: "Sam Rivera", Location: "Lisbon" });
  expect(p.sections).toEqual({ Basics: expect.any(String), Positioning: "Backend engineer focused on payments." });
  expect(getProfile(await fullEn.docs())!.basics.Email).toBe("sam@example.com");
});

test("en: projects read the Summary section", async () => {
  expect(listProjects(await pubEn.docs(), { company: "acme" })).toEqual([{
    name: "Reconciliation rewrite", company: "Acme Pay", start: "2022-02", end: "2022-11", role: "Tech lead",
    tech: ["Go", "Kafka"], summary: "Rebuilt daily payment reconciliation on a Kafka pipeline.",
    file: "data/projects/reconciliation.md" }]);
});

test("en: timeline reads the Education table", async () => {
  const t = buildTimeline(await fullEn.docs(), "full", { now });
  expect(t).toContainEqual({ kind: "education", name: "Example University", role: "Computer Science · BSc", start: "2012-09", end: "2016-06", file: "data/education.md" });
});

test("en: search hits English sections and respects private blocks", async () => {
  expect(search(await pubEn.docs(), "kafka pipeline")[0]).toMatchObject({ file: "data/projects/reconciliation.md", section: "Summary" });
  expect(search(await pubEn.docs(), "Example Bank")).toEqual([]);
  expect(search(await fullEn.docs(), "Example Bank")[0].file).toBe("data/projects/reconciliation.md");
});

test("en: private blocks removed at public; mentor blocks and comments always removed", async () => {
  const p = (await pubEn.get("data/projects/reconciliation.md"))!.body;
  const f = (await fullEn.get("data/projects/reconciliation.md"))!.body;
  expect(p).not.toContain("Example Bank");
  expect(f).toContain("Example Bank");
  expect(p).toContain("Nightly batch jobs");
  for (const b of [p, f]) {
    expect(b).not.toContain("[!mentor]");
    expect(b).not.toContain("Reason:");
    expect(b).not.toContain("<!--");
  }
});
