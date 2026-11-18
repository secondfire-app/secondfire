import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

// Release automation belonged to the original author and is absent in the private fork.
it("has no APK publication workflow, hosted project or automatic updates", () => {
  expect(
    existsSync(
      path.resolve(import.meta.dirname, "../../../../../.github/workflows/release-android-apk.yml"),
    ),
  ).toBe(false);
  const { expo } = JSON.parse(
    readFileSync(path.resolve(import.meta.dirname, "../../../app.json"), "utf8"),
  );
  expect(expo.owner).toBeUndefined();
  expect(expo.extra?.eas?.projectId).toBeUndefined();
  expect(expo.updates).toEqual({ enabled: false });
});
