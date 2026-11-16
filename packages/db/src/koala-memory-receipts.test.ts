import { expect, it } from "vitest";
import {
  MEMORY_RECEIPT_PATH_FIELDS,
  memoryReceiptOrigin,
  memoryReceiptPaths,
  normalizeMemoryReceiptPath,
} from "./koala-memory-receipts.js";

it("reads only the real document fields", () => {
  expect(MEMORY_RECEIPT_PATH_FIELDS).toEqual([
    "document.path",
    "documents[].path",
    "document",
    "from",
    "to",
  ]);
  expect(
    memoryReceiptPaths({
      document: { path: "./a" },
      documents: [{ path: "b" }],
      from: "dir/../c.md",
      to: "d",
      path: "ignored.md",
      skill: { path: "ignored.md" },
      content: "e.md",
      command: "touch f.md",
      nested: { path: "g.md" },
    }),
  ).toEqual(["a.md", "b.md", "c.md", "d.md"]);
});
it("handles document batches and string references without scanning other resources", () => {
  expect(
    memoryReceiptPaths({
      documents: [{ path: "a" }, { path: "b.md", content: { path: "secret.md" } }],
    }),
  ).toEqual(["a.md", "b.md"]);
  expect(memoryReceiptPaths({ document: "a" })).toEqual(["a.md"]);
});
it.each([
  {},
  { document: "../outside.md" },
  { document: `${"a".repeat(510)}.md` },
  { document: "a\\b.md" },
  { folder: { path: "folder" } },
  { skill: { path: "skill" } },
  { path: "ignored.md" },
  { document: "\uD800.md" },
])("omits non-sheet and invalid paths: %j", (args) => {
  expect(memoryReceiptPaths(args)).toEqual([]);
});
it.each(["legale/lezioni", "/legale/lezioni.md", "./legale//lezioni.md", "Legale/Lezioni.md"])(
  "canonicalizes %s to the sheet name",
  (path) => {
    expect(normalizeMemoryReceiptPath(path)).toBe("legale/lezioni.md");
  },
);
it("normalizes Unicode NFC and deduplicates aliases", () => {
  expect(
    memoryReceiptPaths({
      documents: [{ path: "Legale/Caffe\u0301" }, { path: "/legale/caffé.md" }],
    }),
  ).toEqual(["legale/caffé.md"]);
});
it.each(["verbale 12.03", "verbale 12.03.md", "verbale 12.03.MD"])(
  "uses the same dotted sheet identity when writing and reading %s",
  (path) => {
    expect(memoryReceiptPaths({ document: path })).toEqual(["verbale 12.03.md"]);
    expect(normalizeMemoryReceiptPath(path)).toBe("verbale 12.03.md");
  },
);
it("preserves mdx and appends md to every other suffix", () => {
  expect(memoryReceiptPaths({ documents: [{ path: "a.mdx" }, { path: "a.txt" }] })).toEqual([
    "a.mdx",
    "a.txt.md",
  ]);
});
it("accepts 512 characters and records at most 20 distinct paths", () => {
  const path = `${"a".repeat(509)}.md`;
  expect(memoryReceiptPaths({ document: path })).toEqual([path]);
  expect(
    memoryReceiptPaths({ documents: Array.from({ length: 25 }, (_, n) => ({ path: `${n}` })) }),
  ).toHaveLength(20);
});
it("treats percent signs, question marks and hashes as literal file names", () => {
  expect(
    memoryReceiptPaths({
      documents: ["100%.md", "a%2Fb.md", "what?.md", "hash#.md"].map((path) => ({ path })),
    }),
  ).toEqual(["100%.md", "a%2fb.md", "what?.md", "hash#.md"]);
});

it.each([
  ["user", true, "person"],
  ["call_end", true, "person"],
  ["follow_up", true, "person"],
  ["follow_up", false, "agent"],
  ["skill", true, "person"],
  ["skill", false, "other"],
  ["reaction", true, "person"],
  ["routine", false, "routine"],
  ["webhook", false, "external"],
  ["messaging", false, "external"],
  ["helper", false, "agent"],
  ["future-trigger", false, "other"],
  [null, false, "other"],
] as const)("maps internal origin %s to a stable category", (trigger, started, expected) => {
  expect(memoryReceiptOrigin(trigger, started)).toBe(expected);
});
