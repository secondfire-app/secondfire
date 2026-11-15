import { expect, it } from "vitest";
import { MEMORY_RECEIPT_PATH_FIELDS, memoryReceiptPaths } from "./koala-memory-receipts.js";

it("reads only the documented structured fields", () => {
  expect(MEMORY_RECEIPT_PATH_FIELDS).toEqual(["document.path", "path", "from", "to"]);
  expect(
    memoryReceiptPaths({
      document: { path: "./a.md" },
      path: "a.md",
      from: "dir/../b.md",
      to: "c.md",
      content: "d.md",
      command: "touch e.md",
      nested: { path: "f.md" },
    }),
  ).toEqual(["a.md", "b.md", "c.md"]);
});
it("handles structured batches without scanning arbitrary nested content", () => {
  expect(
    memoryReceiptPaths({
      document: [{ path: "a.md" }, { path: "b.md", content: { path: "secret.md" } }],
    }),
  ).toEqual(["a.md", "b.md"]);
});
it.each([
  {},
  { path: "../outside.md" },
  { path: "/absolute.md" },
  { path: "a.txt" },
  { path: `${"a".repeat(510)}.md` },
  { path: "a\\b.md" },
])("retains pathless evidence for unrecognized paths: %j", (args) => {
  expect(memoryReceiptPaths(args)).toEqual([null]);
});
it("accepts 512 characters and records at most 20 distinct paths", () => {
  const path = `${"a".repeat(509)}.md`;
  expect(memoryReceiptPaths({ path })).toEqual([path]);
  expect(
    memoryReceiptPaths({ path: Array.from({ length: 25 }, (_, n) => `${n}.md`) }),
  ).toHaveLength(20);
});

it("treats percent signs, question marks and hashes as literal file names", () => {
  expect(memoryReceiptPaths({ path: ["100%.md", "a%2Fb.md", "what?.md", "hash#.md"] })).toEqual([
    "100%.md",
    "a%2Fb.md",
    "what?.md",
    "hash#.md",
  ]);
});
it("keeps pathless evidence for malformed Unicode without failing the successful write", () => {
  expect(memoryReceiptPaths({ path: "\uD800.md" })).toEqual([null]);
});
