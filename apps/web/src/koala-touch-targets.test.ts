import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const read = (name: string) => readFileSync(new URL(name, import.meta.url), "utf8");

// The sizes themselves are measured in a real browser (see the refinement report); this keeps the
// stylesheet attached and aimed at the shared controls through the nightly merges from the original.
it("loads the finger-sized targets with the app's styles, for touch screens only", () => {
  expect(read("./styles.css")).toContain('@import "./koala-touch-targets.css";');
  const css = read("./koala-touch-targets.css");
  expect(css).toContain("@media (pointer: coarse)");
  expect(css.match(/44px/g)?.length).toBeGreaterThanOrEqual(3);
  for (const control of [
    ":where(button, a):where(.size-6, .size-7, .size-8, .size-9)",
    '[data-slot="dialog-close"]',
    '[data-slot="tabs-trigger"]',
    '[data-slot="dropdown-menu-item"]',
    "[data-koala-touch]",
  ])
    expect(css, control).toContain(control);
  // In the components layer a utility class on one control still wins.
  expect(
    css
      .trimStart()
      .replace(/^\/\*[\s\S]*?\*\//, "")
      .trimStart(),
  ).toMatch(/^@layer components/);
});

it("says «Nessuna novità» in the bell's empty list", () => {
  const catalog = read("../../../packages/i18n/locales/it/messages.po");
  expect(catalog).toContain('msgid "No runs yet"\nmsgstr "Nessuna novità"');
});
