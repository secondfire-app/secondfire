import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// The fork deliberately removed upstream publishing workflows before this step.
it("has no desktop publication workflow or default release feed", () => {
  expect(
    existsSync(path.resolve(import.meta.dirname, "../../../.github/workflows/release-desktop.yml")),
  ).toBe(false);
  const metadata = JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, "../package.json"), "utf8"),
  );
  expect(metadata.build.publish).toEqual([]);
});
