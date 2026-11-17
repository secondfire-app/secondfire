import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

// koala-theme.css restyles the original's screens from outside. Most of its selectors hang on
// attributes the fork puts in the components; a few still hang on a class or a slot name of the
// original, and those break in silence when a nightly update renames the class. This test fails
// instead, naming the rule to look at.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const read = (file: string) => readFileSync(path.join(root, file), "utf8");
const theme = read("apps/web/src/koala-theme.css");

/** [the file that must still carry the hook, the hook as written there, the selector that needs it] */
const hooks: Array<[file: string, hook: string, selector: string]> = [
  // The line where one writes.
  ["apps/web/src/pages/shell/composer.tsx", "size-8", "button.size-8"],
  [
    "apps/web/src/pages/shell/composer.tsx",
    'data-testid="composer-bar"',
    '[data-testid="composer-bar"]',
  ],
  [
    "apps/web/src/pages/shell/composer.tsx",
    '"bg-background dark:bg-card"',
    '[data-testid="composer-bar"].bg-background',
  ],
  ["apps/web/src/pages/shell/composer.tsx", 'docked ? "p-0"', ".koala-composer:not(.p-0)"],
  ["apps/web/src/pages/shell/composer.tsx", "data-expanded={expanded}", '[data-expanded="false"]'],
  ["apps/web/src/pages/shell/composer-parts.tsx", "size-8", "button.size-8"],
  [
    "apps/web/src/components/composer/HoldToTalk.tsx",
    "size-8 shrink-0 touch-none",
    "button.size-8.touch-none",
  ],
  [
    "apps/web/src/components/composer/HoldToTalk.tsx",
    "bg-destructive-fill",
    ":not(.bg-destructive-fill)",
  ],
  // The shared secondary button and the grey boxes of the agent's panel.
  [
    "packages/ui-web/src/components/ui/button.tsx",
    "bg-secondary text-secondary-foreground",
    '[data-slot="button"].bg-secondary',
  ],
  ["apps/web/src/pages/shell/bot-panel.tsx", "bg-muted/50", ".bg-muted\\/50"],
  ["apps/web/src/pages/shell/bot-settings-sections.tsx", "bg-muted/50", ".bg-muted\\/50"],
  ["apps/web/src/pages/shell/computer-panel.tsx", "bg-muted/50", ".bg-muted\\/50"],
  ["apps/web/src/pages/RoutineList.tsx", "bg-muted/50", ".bg-muted\\/50"],
  ["apps/web/src/pages/KnowledgeSection.tsx", "bg-muted/50", ".bg-muted\\/50"],
  ["apps/web/src/pages/ScratchpadSection.tsx", "bg-muted/50", ".bg-muted\\/50"],
  [
    "apps/web/src/pages/shell/bot-panel.tsx",
    'data-testid="bot-profile-header"',
    '[data-testid="bot-profile-header"]',
  ],
  // The side panel: the head reaches its edges from the 20px the panel pads with.
  ["apps/web/src/pages/shell/side-panel.tsx", "data-koala-panel-box", "[data-koala-panel-box]"],
  ["apps/web/src/pages/shell/side-panel.tsx", "px-5 py-[17px]", "margin-inline: -12px"],
  [
    "apps/web/src/pages/ResizableSidePanel.tsx",
    'data-testid="side-panel"',
    '[data-testid="side-panel"]',
  ],
  // Heads, menu, pop-ups.
  [
    "apps/web/src/pages/shell/chat-header.tsx",
    "data-koala-chat-header",
    "[data-koala-chat-header] > div > button",
  ],
  [
    "apps/web/src/pages/shell/chat-header.tsx",
    'data-testid="bot-settings-trigger"',
    '[data-testid="bot-settings-trigger"]',
  ],
  [
    "apps/web/src/pages/shell/sidebar-header.tsx",
    "data-koala-menu-head",
    "[data-koala-menu-head] > div:last-child button",
  ],
  [
    "apps/web/src/components/SidebarFooter.tsx",
    'data-testid="account-menu-header"',
    '[data-testid="account-menu-header"]',
  ],
  ["apps/web/src/components/SidebarFooter.tsx", "data-koala-menu-line", "[data-koala-menu-line]"],
  [
    "apps/web/src/pages/PluginsOverlay.tsx",
    'data-koala-window="plain"',
    '[data-koala-window="plain"]',
  ],
  [
    "packages/ui-web/src/components/ui/dialog.tsx",
    'data-slot="dialog-header"',
    '[data-slot="dialog-header"]',
  ],
  ["packages/ui-web/src/components/ui/card.tsx", 'data-slot="card"', '[data-slot="card"]'],
  [
    "packages/ui-web/src/components/ui/empty.tsx",
    'data-slot="empty-icon"',
    '[data-slot="empty-icon"]',
  ],
  [
    "packages/ui-web/src/components/ui/empty.tsx",
    'data-slot="empty-title"',
    '[data-slot="empty-title"]',
  ],
  [
    "packages/ui-web/src/components/ui/input-group.tsx",
    'data-slot="input-group-control"',
    '[data-slot="input-group-control"]',
  ],
  // Text and signs.
  ["apps/web/src/pages/shell/sidebar-roster.tsx", "text-status-working", ".text-status-working"],
  ["packages/chat-ui/src/markdown.web.css", ".rk-chat-markdown a", ".rk-chat-markdown a"],
  ["packages/ui-web/src/logo-avatar.tsx", "koala-segno", ".koala-segno > rect:first-child"],
  [
    "apps/web/src/pages/ActivityList.tsx",
    'data-testid="activity-list"',
    '[data-testid="activity-list"]',
  ],
  [
    "apps/web/src/pages/shell/transcript.tsx",
    'data-testid="transcript"',
    '[data-testid="transcript"]',
  ],
  ["apps/web/src/pages/shell/transcript.tsx", "koalaFrameMarks(", "[data-koala-frame]"],
  [
    "apps/web/src/pages/shell/message-view.tsx",
    'data-testid="message-bot-bubble"',
    '[data-testid="message-bot-bubble"]',
  ],
  // The fork's own draft card and Memoria.
  ["apps/web/src/components/koala-access-email.tsx", "rounded-full", "button.rounded-full"],
  ["apps/web/src/components/koala-access-email.tsx", "flex flex-wrap", ".flex.flex-wrap"],
  ["apps/web/src/pages/memory/MemoryPage.tsx", "memory-navigation", ".memory-navigation"],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    'className="memory-new"',
    ".memory-tree > .memory-new",
  ],
];

describe("koala-theme.css", () => {
  it.each(hooks)("%s still carries «%s»", (file, hook, selector) => {
    expect(theme, `the rule on ${selector} is gone: drop this line`).toContain(selector);
    expect(read(file), `koala-theme.css needs it for ${selector}`).toContain(hook);
  });

  it("styles no window, sheet or backdrop from outside the layers", () => {
    // A rule here on every dialog would beat the classes of each single window: an enlarged
    // picture, a full-screen page, a sheet rising from the bottom.
    const unlayered = theme.replace(/@layer components \{[\s\S]*?\n\}\n/g, "");
    for (const slot of ["dialog-content", "dialog-overlay", "sheet-content", "sheet-overlay"]) {
      const rules = unlayered.match(new RegExp(`\\[data-slot="${slot}"\\][^{,]*[{,]`, "g")) ?? [];
      expect(
        rules.filter((rule) => !rule.includes("[data-koala-window")),
        slot,
      ).toEqual([]);
    }
    expect(unlayered).not.toMatch(
      /\[data-slot="(popover|dropdown-menu|context-menu|select)-content"\]\s*[,{]/,
    );
  });

  it("keeps the dark page a step lighter than the menu, with the original's translucent border", () => {
    expect(theme).toMatch(
      /\[data-theme="dark"\] \{\s*--background: #121212;\s*--sidebar: #0a0a0a;/,
    );
    expect(theme).not.toMatch(/--border:/);
  });
});
