import { describe, expect, it } from "vitest";
import { koalaLineDiff } from "./koala-line-diff";

describe("koalaLineDiff", () => {
  it("keeps the shared lines and marks what each version adds or drops", () => {
    expect(koalaLineDiff("a\nb\nc", "a\nx\nc")).toEqual([
      { kind: "same", text: "a" },
      { kind: "removed", text: "b" },
      { kind: "added", text: "x" },
      { kind: "same", text: "c" },
    ]);
    expect(koalaLineDiff("", "nuovo")).toEqual([{ kind: "added", text: "nuovo" }]);
  });
});
