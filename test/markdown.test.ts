import { expect, test } from "vitest";
import { parseDocument, splitSections, stripAnchors, stripHtmlComments, stripMentorBlocks } from "../src/core/markdown.js";

test("parses front matter and keeps template comments out of values", () => {
  const d = parseDocument("---\ntype: project\nstart: 2023-03   # YYYY-MM\nend: present\n---\n# T\n");
  expect(d.valid).toBe(true);
  expect(d.frontMatter).toMatchObject({ type: "project", start: "2023-03", end: "present" });
  expect(d.body).toBe("# T\n");
});

test("CRLF, missing and invalid front matter", () => {
  expect(parseDocument("---\r\ntype: x\r\n---\r\nhi\r\n").body).toBe("hi\n");
  expect(parseDocument("# no fm").valid).toBe(false);
  expect(parseDocument("# no fm").body).toBe("# no fm");
  const bad = parseDocument("---\na: [\n---\nbody");
  expect(bad.valid).toBe(false);
  expect(bad.frontMatter).toEqual({});
  expect(bad.body).toBe("body");
});

test("start: 2021 stays usable", () => {
  expect(parseDocument("---\nstart: 2021\n---\n").frontMatter.start).toBe(2021);
});

test("dates in front matter stay strings", () => {
  expect(parseDocument("---\nupdated: 2026-01-10\n---\n").frontMatter.updated).toBe("2026-01-10");
});

test("strips comments and mentor blocks", () => {
  expect(stripHtmlComments("a<!-- x\ny -->b")).toBe("ab");
  const md = "p1\n\n> [!mentor] M-20261201-01 · 建议 · 待处理 · A\n> 理由：x\n>\n> **回复**：y\n\np2\n> normal quote\n";
  expect(stripMentorBlocks(md)).toBe("p1\n\n\np2\n> normal quote\n");
});

test("sections ignore headings in code fences and strip anchors", () => {
  const s = splitSections("intro\n## A\none\n```\n## not\n```\n### 成果：快 {#r-fast}\ntwo\n");
  expect(s.map((x) => [x.level, stripAnchors(x.heading)])).toEqual([[0, ""], [2, "A"], [3, "成果：快"]]);
  expect(s[1].text).toContain("## not");
  expect(s[0].text).toBe("intro\n");
});
