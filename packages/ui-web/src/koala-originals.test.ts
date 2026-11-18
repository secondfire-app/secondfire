import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const here = (file: string) => new URL(`./${file}`, import.meta.url);

/**
 * Koala fork policy: the original's files stay where they are, so its changes keep merging
 * into files that exist; the koala itself is drawn in the fork's own koala-* files.
 */
describe("the original's avatar files", () => {
  it.each(["logo-avatar.tsx", "logo-avatar-body.tsx", "logo-avatar.css", "logo-avatar.test.tsx"])(
    "keeps %s in place",
    (file) => {
      expect(existsSync(here(file))).toBe(true);
    },
  );

  it.each(["logo-avatar.tsx", "logo-avatar-body.tsx"])(
    "%s only hands over to the fork's koala files",
    (file) => {
      const source = readFileSync(here(file), "utf8");
      expect(source).toMatch(/from "\.\/koala-[\w-]+\.js"/);
      expect(source).not.toMatch(/<svg|<path|<rect|useState|useMemo/);
      expect(source.trim().split("\n").length).toBeLessThanOrEqual(12);
    },
  );

  it("keeps no drawing rule in logo-avatar.css", () => {
    const css = readFileSync(here("logo-avatar.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css.trim()).toBe("");
  });
});
