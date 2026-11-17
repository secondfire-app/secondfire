import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// koala-apple.css draws the second look (17/11/2026) from outside the original's screens. Its
// rules hang on `data-koala-*` attributes the fork puts in the components. This test names the
// component that must still carry each attribute, and the few hooks that are the original's own
// (a slot name of a shared component): those break in silence when a nightly update renames
// them, and here they fail instead.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const look = read("apps/web/src/koala-apple.css");

/** [the file that must still carry the hook, the hook as written there, the selector that needs it] */
const hooks: Array<[file: string, hook: string, selector: string]> = [
  // 3. Bubbles.
  ["apps/web/src/pages/shell/message-view.tsx", 'data-koala-bubble="agent"', "[data-koala-bubble"],
  ["apps/web/src/pages/shell/message-view.tsx", 'data-koala-bubble="user"', "[data-koala-bubble"],
  ["apps/web/src/pages/shell/transcript.tsx", "data-koala-reactions", "[data-koala-reactions]"],
  ["apps/web/src/pages/shell/transcript.tsx", "koalaFrameMarks(", "[data-koala-frame]"],
  ["apps/web/src/pages/shell/transcript.tsx", "data-message-id", "[data-message-id]"],
  // 13. Movement: the original's own slot names (fragile).
  ["packages/ui-web/src/components/ui/button.tsx", 'data-slot="button"', '[data-slot="button"]'],
  [
    "packages/ui-web/src/components/ui/popover.tsx",
    'data-slot="popover-content"',
    '[data-slot="popover-content"]',
  ],
  [
    "packages/ui-web/src/components/ui/dropdown-menu.tsx",
    'data-slot="dropdown-menu-content"',
    '[data-slot="dropdown-menu-content"]',
  ],
  [
    "packages/ui-web/src/components/ui/context-menu.tsx",
    'data-slot="context-menu-content"',
    '[data-slot="context-menu-content"]',
  ],
  [
    "packages/ui-web/src/components/ui/sheet.tsx",
    'data-slot="sheet-content"',
    '[data-slot="sheet-content"][data-side="bottom"]',
  ],
  ["packages/ui-web/src/components/ui/sheet.tsx", "data-starting-style", "[data-starting-style]"],
];

/** The declarations of every rule outside `@layer components` whose selector names `slot`. */
function unlayeredDeclarations(slot: string): string[] {
  const unlayered = look
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/@layer components \{[\s\S]*?\n\}\n/g, "");
  const found: string[] = [];
  for (const rule of unlayered.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!rule[1]?.includes(`[data-slot="${slot}"]`)) continue;
    for (const line of (rule[2] ?? "").split(";")) {
      const property = line.split(":")[0]?.trim();
      if (property) found.push(property);
    }
  }
  return found;
}

describe("koala-apple.css", () => {
  it.each(hooks)("%s still carries «%s»", (file, hook, selector) => {
    expect(look, `the rule on ${selector} is gone: drop this line`).toContain(selector);
    expect(read(file), `koala-apple.css needs it for ${selector}`).toContain(hook);
  });

  it("is loaded after the first look", () => {
    const styles = read("apps/web/src/styles.css");
    expect(styles.indexOf("koala-apple.css")).toBeGreaterThan(styles.indexOf("koala-theme.css"));
  });

  it("changes only how a shared window, sheet or pop-up moves, never its shape", () => {
    // A rule outside the layers on every window would beat the classes of each single one (an
    // enlarged picture, a full-screen page, a call). Only timing and the start of a movement
    // are set from here.
    const movement =
      /^(--tw-(enter|exit)-(scale|translate-[xy])|animation-(duration|timing-function)|transition(-duration|-timing-function)?|translate|opacity)$/;
    for (const slot of [
      "dialog-content",
      "dialog-overlay",
      "sheet-content",
      "sheet-overlay",
      "popover-content",
      "dropdown-menu-content",
      "context-menu-content",
      "select-content",
    ]) {
      expect(
        unlayeredDeclarations(slot).filter((property) => !movement.test(property)),
        slot,
      ).toEqual([]);
    }
  });

  it("honours «riduci movimento»", () => {
    expect(look).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
