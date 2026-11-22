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
  [
    "apps/web/src/pages/shell/chat/message-view.tsx",
    'data-koala-bubble="agent"',
    "[data-koala-bubble",
  ],
  [
    "apps/web/src/pages/shell/chat/message-view.tsx",
    'data-koala-bubble="user"',
    "[data-koala-bubble",
  ],
  [
    "apps/web/src/pages/shell/chat/transcript.tsx",
    "data-koala-reactions",
    "[data-koala-reactions]",
  ],
  ["apps/web/src/pages/shell/chat/transcript.tsx", "koalaFrameMarks(", "[data-koala-frame]"],
  ["apps/web/src/pages/shell/chat/transcript.tsx", "data-message-id", "[data-message-id]"],
  // A message's commands on a touch screen (comparison, point 1).
  [
    "apps/web/src/pages/shell/chat/message-hover-actions.tsx",
    "data-koala-open",
    "[data-koala-open]",
  ],
  // The skill packs of Competenze (collaudo 21/11/2026).
  [
    "apps/web/src/components/integrations/skills-dialog.tsx",
    'data-testid="skill-packs"',
    '[data-testid="skill-packs"]',
  ],
  // The account key of the pages before the app (collaudo 21/11/2026).
  [
    "apps/web/src/components/account/AccountMenu.tsx",
    'data-testid="account-menu"',
    '[data-testid="account-menu"]',
  ],
  // A section of the settings (comparison, point 8 and ritocco 18).
  [
    "apps/web/src/pages/settings/AccountSettingsOverlay.tsx",
    "data-koala-settings-edit",
    "[data-koala-settings-edit]",
  ],
  [
    "apps/web/src/pages/settings/AccountSettingsOverlay.tsx",
    'data-testid="account-card"',
    '[data-testid="account-card"]',
  ],
  [
    "packages/ui-web/src/components/ui/toggle-group.tsx",
    'data-slot="toggle-group"',
    '[data-slot="toggle-group"]',
  ],
  [
    "packages/ui-web/src/components/ui/toggle-group.tsx",
    'data-slot="toggle-group-item"',
    '[data-slot="toggle-group-item"]',
  ],
  [
    "packages/ui-web/src/components/ui/select.tsx",
    'data-slot="select-trigger"',
    '[data-slot="select-trigger"]',
  ],
  [
    "packages/ui-web/src/components/ui/select.tsx",
    'data-slot="select-icon"',
    '[data-slot="select-icon"]',
  ],
  [
    "packages/ui-web/src/components/ui/select.tsx",
    'data-slot="select-trigger"',
    '[data-slot="select-trigger"]',
  ],
  // The account menu and the «+» menu (comparison, ritocco 10).
  [
    "apps/web/src/pages/shell/bots/bot-picker.tsx",
    "data-koala-create-row",
    "[data-koala-create-row]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-header.tsx",
    'data-koala-glass-menu="create"',
    '[data-koala-glass-menu="create"]',
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-footer.tsx",
    'data-koala-glass-menu="account"',
    '[data-koala-glass-menu="account"]',
  ],
  // The agent's model as a card row, its settings as white groups (comparison v3, point A).
  [
    "apps/web/src/pages/shell/koala-card.tsx",
    "data-koala-card-control",
    "[data-koala-card-control",
  ],
  [
    "apps/web/src/pages/shell/bots/bot-settings-sections.tsx",
    "data-koala-card-settings-group",
    "[data-koala-card-settings-group]",
  ],
  [
    "apps/web/src/pages/shell/bots/bot-panel.tsx",
    "data-koala-card-settings",
    "[data-koala-card-settings]",
  ],
  // The card's inner pages and its computer (comparison v3, point B).
  [
    "apps/web/src/pages/shell/bots/bot-panel.tsx",
    "data-koala-card-view-title",
    "[data-koala-card-view-title]",
  ],
  [
    "apps/web/src/pages/shell/computers/computer-panel.tsx",
    "data-koala-computer-row",
    "[data-koala-computer-row]",
  ],
  [
    "apps/web/src/pages/shell/computers/computer-panel.tsx",
    "data-koala-computer-key",
    "[data-koala-computer-key]",
  ],
  // The «@» menu of the field (comparison v3, point C).
  [
    "apps/web/src/pages/shell/composer/composer-parts.tsx",
    "data-koala-mention-row",
    "[data-koala-mention-row]",
  ],
  [
    "apps/web/src/pages/shell/composer/composer-parts.tsx",
    "data-koala-mention-icon",
    "[data-koala-mention-icon]",
  ],
  [
    "apps/web/src/pages/shell/composer/composer-parts.tsx",
    "data-koala-mention-name",
    "[data-koala-mention-name]",
  ],
  [
    "apps/web/src/pages/shell/composer/composer-parts.tsx",
    "data-koala-mention-at",
    "[data-koala-mention-at]",
  ],
  [
    "apps/web/src/pages/shell/composer/composer-parts.tsx",
    "data-koala-mention-subtitle",
    "[data-koala-mention-subtitle]",
  ],
  // Memory on a wide screen (comparison v3, point E).
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory-sheet-title",
    "[data-koala-memory-sheet-title]",
  ],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory-title-row",
    "[data-koala-memory-title-row]",
  ],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory-edit",
    "[data-koala-memory-edit]",
  ],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory-origin",
    "[data-koala-memory-origin]",
  ],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory-text",
    "[data-koala-memory-text]",
  ],
  // «Mentre non c'eri» in the second look (comparison v3, point F).
  [
    "apps/web/src/pages/away-summary/AwaySummaryPage.tsx",
    "data-koala-away-page",
    "[data-koala-away-page]",
  ],
  [
    "apps/web/src/pages/away-summary/AwaySummaryPage.tsx",
    "data-koala-away-head",
    "[data-koala-away-head]",
  ],
  [
    "apps/web/src/pages/away-summary/AwaySummaryPage.tsx",
    "data-koala-away-rows",
    "[data-koala-away-rows]",
  ],
  [
    "apps/web/src/pages/away-summary/AwaySummaryPage.tsx",
    "data-koala-away-need",
    "[data-koala-away-need]",
  ],
  [
    "apps/web/src/pages/away-summary/AwaySummaryPage.tsx",
    "data-koala-away-row-arrow",
    "[data-koala-away-row-arrow]",
  ],
  // A table in a bubble (comparison v3, ritocco 23).
  ["packages/chat-ui/src/markdown-table.tsx", "data-koala-table-tools", "[data-koala-table-tools]"],
  [
    "packages/chat-ui/src/markdown-table.tsx",
    "data-koala-table-gutter",
    "[data-koala-table-gutter]",
  ],
  // An agent waiting for the person (decision G).
  [
    "apps/web/src/pages/shell/sidebar/sidebar-roster.tsx",
    "data-koala-row-waiting",
    "[data-koala-row-waiting]",
  ],
  // Lo stato di Johnny si vede (22/11/2026): the dots after «Johnny sta lavorando».
  [
    "apps/web/src/components/ai/CollaborationMarker.tsx",
    "data-koala-working-dots",
    "[data-koala-working-dots]",
  ],
  // The list's search (comparison, point 7).
  [
    "apps/web/src/pages/space/SpaceSearch.tsx",
    "data-koala-search-kind",
    "[data-koala-search-kind]",
  ],
  [
    "apps/web/src/pages/shell/chat/message-hover-actions.tsx",
    "data-koala-side",
    "[data-koala-side",
  ],
  [
    "apps/web/src/components/messages/MessageHoverMetadata.tsx",
    'data-testid="message-hover-rail"',
    '[data-testid="message-hover-rail"]',
  ],
  // Rispondere dal telefono (22/11/2026): the drag, the sheet and «Seleziona testo».
  [
    "apps/web/src/pages/shell/chat/message-hover-actions.tsx",
    "data-koala-swipe-reply",
    "[data-koala-swipe-reply]",
  ],
  [
    "apps/web/src/pages/shell/koala-bubble-swipe.ts",
    '"data-koala-swipe"',
    "[data-message-id][data-koala-swipe]",
  ],
  [
    "apps/web/src/pages/shell/koala-bubble-swipe.ts",
    '"data-koala-swipe-armed"',
    "[data-message-id][data-koala-swipe-armed]",
  ],
  [
    "apps/web/src/pages/shell/chat/koala-message-sheet.tsx",
    "data-koala-message-sheet",
    "[data-koala-message-sheet]",
  ],
  [
    "apps/web/src/pages/shell/chat/koala-message-sheet.tsx",
    "data-koala-message-reactions",
    "[data-koala-message-reactions]",
  ],
  [
    "apps/web/src/pages/shell/chat/koala-message-text-sheet.tsx",
    "data-koala-message-text-sheet",
    "[data-koala-message-text-sheet]",
  ],
  [
    "apps/web/src/pages/shell/chat/koala-message-text-sheet.tsx",
    "data-koala-message-quote",
    "[data-koala-message-quote]",
  ],
  [
    "apps/web/src/pages/shell/chat/koala-message-text-sheet.tsx",
    "data-koala-sheet-head",
    "[data-koala-sheet-head]",
  ],
  [
    "apps/web/src/pages/shell/koala-sheet.tsx",
    "data-koala-sheet-handle",
    "[data-koala-sheet-handle]",
  ],
  [
    "apps/web/src/pages/shell/koala-sheet.tsx",
    '"data-koala-sheet-dragging"',
    "[data-koala-sheet-dragging]",
  ],
  // 2. The chat: glass keys, the two menus, the field.
  [
    "apps/web/src/pages/shell/chat/chat-header.tsx",
    "data-koala-chat-header",
    "[data-koala-chat-header]",
  ],
  [
    "apps/web/src/pages/shell/chat/chat-header.tsx",
    'data-koala-glass="round"',
    '[data-koala-glass="round"]',
  ],
  [
    "apps/web/src/pages/shell/chat/chat-header.tsx",
    'data-koala-glass="capsule"',
    '[data-koala-glass="capsule"]',
  ],
  ["apps/web/src/pages/shell/chat/chat-header.tsx", "data-koala-name", "[data-koala-name]"],
  [
    "apps/web/src/pages/shell/chat/chat-header.tsx",
    "<KoalaChatNameMenu",
    "[data-koala-glass-menu]",
  ],
  ["apps/web/src/pages/shell/chat/chat-header.tsx", "<KoalaChatEndKeys", "[data-koala-glass-menu]"],
  [
    "apps/web/src/pages/shell/chat/transcript.tsx",
    "data-koala-transcript",
    "[data-koala-transcript]",
  ],
  ["apps/web/src/pages/Shell.tsx", "data-koala-chat-composer", "[data-koala-chat-composer]"],
  [
    "apps/web/src/pages/shell/composer/composer.tsx",
    'data-koala-composer-bar={docked ? "docked" : "chat"}',
    '[data-koala-composer-bar="chat"]',
  ],
  [
    "apps/web/src/pages/shell/composer/composer.tsx",
    "<KoalaComposerAttach",
    '[data-koala-key="attach"]',
  ],
  [
    "apps/web/src/pages/shell/composer/composer-parts.tsx",
    'data-koala-key="send"',
    '[data-koala-key="send"]',
  ],
  [
    "apps/web/src/pages/shell/composer/composer-parts.tsx",
    'data-koala-key="stop"',
    '[data-koala-key="stop"]',
  ],
  [
    "apps/web/src/pages/shell/composer/hold-to-talk.tsx",
    'data-koala-key="mic"',
    '[data-koala-key="mic"]',
  ],
  [
    "apps/web/src/pages/shell/composer/hold-to-talk.tsx",
    "data-koala-recording",
    "[data-koala-recording]",
  ],
  // 2. The original's own names the chat's rules still lean on (fragile).
  [
    "apps/web/src/pages/shell/composer/composer.tsx",
    'data-testid="composer-field"',
    '[data-testid="composer-field"]',
  ],
  [
    "apps/web/src/pages/shell/composer/composer.tsx",
    "data-expanded={expanded}",
    '[data-expanded="true"]',
  ],
  ["apps/web/src/pages/shell/composer/composer.tsx", "text-body-lg", "--text-body-lg: 17px"],
  [
    "packages/ui-web/src/components/ui/dropdown-menu.tsx",
    'data-slot="dropdown-menu-item"',
    '[data-slot="dropdown-menu-item"]',
  ],
  [
    "packages/ui-web/src/components/ui/dropdown-menu.tsx",
    'data-slot="dropdown-menu-label"',
    '[data-slot="dropdown-menu-label"]',
  ],
  [
    "packages/ui-web/src/components/ui/dropdown-menu.tsx",
    'data-slot="dropdown-menu-separator"',
    '[data-slot="dropdown-menu-separator"]',
  ],
  // 1. The list of agents as a page.
  [
    "apps/web/src/pages/shell/sidebar/shell-sidebar.tsx",
    "data-koala-menu=",
    '[data-koala-menu="page"]',
  ],
  [
    "apps/web/src/pages/shell/sidebar/shell-sidebar.tsx",
    'data-koala-menu-key="memory"',
    '[data-koala-menu-key="memory"]',
  ],
  [
    "apps/web/src/pages/shell/sidebar/shell-sidebar.tsx",
    "data-koala-menu-search",
    "[data-koala-menu-search]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/shell-sidebar.tsx",
    "data-koala-menu-list",
    "[data-koala-menu-list]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-header.tsx",
    "data-koala-menu-head",
    "[data-koala-menu-head]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-header.tsx",
    "data-koala-menu-keys",
    "[data-koala-menu-keys]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-header.tsx",
    'data-koala-menu-key="search"',
    '[data-koala-menu-key="search"]',
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-header.tsx",
    'data-koala-menu-key="activity"',
    '[data-koala-menu-key="activity"]',
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-header.tsx",
    'data-koala-menu-key="collapse"',
    '[data-koala-menu-key="collapse"]',
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-header.tsx",
    'data-koala-menu-key="create"',
    '[data-koala-menu-key="create"]',
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-header.tsx",
    "<KoalaProductMark",
    "[data-koala-company]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-footer.tsx",
    "data-koala-menu-foot",
    "[data-koala-menu-foot]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-footer.tsx",
    'data-koala-menu-key="account"',
    '[data-koala-menu-key="account"]',
  ],
  ["apps/web/src/pages/shell/sidebar/sidebar-roster.tsx", "data-koala-row=", "[data-koala-row]"],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-roster.tsx",
    "data-koala-row-name",
    "[data-koala-row-name]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-roster.tsx",
    "data-koala-row-line",
    "[data-koala-row-line]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-roster.tsx",
    "data-koala-row-side",
    "[data-koala-row-side]",
  ],
  // Koala fork, chat nella barra (21/11/2026): the row's «N chat» is now a key of its own
  // (koala-sidebar-chats.tsx, koala-agent-role.css); the old badge keeps its rule.
  ["apps/web/src/pages/shell/koala-menu.tsx", "data-koala-chat-count", "[data-koala-chat-count]"],
  ["apps/web/src/pages/shell/sidebar/sidebar-roster.tsx", "koalaRow.avatar(", "koala 48"],
  ["apps/web/src/pages/away-summary/AwaySummaryPage.tsx", "data-koala-away=", "[data-koala-away]"],
  // 1. The original's own names the list's rules still lean on (fragile).
  ["apps/web/src/pages/shell/sidebar/sidebar-roster.tsx", "data-roster-time", "[data-roster-time]"],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-roster.tsx",
    "data-roster-unread-dot",
    "[data-roster-unread-dot]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-header.tsx",
    "aria-pressed={searchOpen}",
    '[aria-pressed="true"]',
  ],
  [
    "packages/ui-web/src/components/ui/input-group.tsx",
    'data-slot="input-group-addon"',
    '[data-slot="input-group-addon"]',
  ],
  // 5. A new chat greets: the definitive koala in its «saluta» state (koala-face.tsx).
  [
    "apps/web/src/pages/shell/koala-chats-ui.tsx",
    'className="koala-greeting-koala"',
    ".koala-greeting-koala",
  ],
  [
    "apps/web/src/pages/shell/koala-chats-ui.tsx",
    "data-koala-empty-chat",
    "[data-koala-empty-chat]",
  ],
  [
    "apps/web/src/pages/shell/koala-chat-viewport.tsx",
    "data-koala-chat-viewport",
    "[data-koala-chat-viewport]",
  ],
  ["packages/ui-web/src/bot-avatar.tsx", "className={className}", ".koala-greeting-koala"],
  // 4. Cards in the chat.
  ["apps/web/src/components/koala-access-email.tsx", "data-koala-draft", "[data-koala-draft]"],
  [
    "apps/web/src/components/koala-access-email.tsx",
    "data-koala-draft-actions",
    "[data-koala-draft-actions]",
  ],
  [
    "apps/web/src/pages/shell/chat/message-view.tsx",
    "koalaAskMarks(block)",
    '[data-koala-ask="approval"]',
  ],
  ["apps/web/src/pages/shell/chat/message-view.tsx", "<KoalaAskHead", "[data-koala-ask-head]"],
  ["apps/web/src/components/messages/AskCard.tsx", "data-koala-ask-card", "[data-koala-ask-card]"],
  [
    "apps/web/src/components/messages/AskCard.tsx",
    "data-koala-ask-question",
    "[data-koala-ask-question]",
  ],
  ["apps/web/src/components/messages/AskCard.tsx", "data-koala-ask-fact", "[data-koala-ask-fact]"],
  [
    "apps/web/src/components/messages/AskCard.tsx",
    "data-koala-ask-actions",
    "[data-koala-ask-actions]",
  ],
  [
    "apps/web/src/components/messages/AskCard.tsx",
    "data-koala-ask-action={action.id}",
    '[data-koala-ask-action="allow"]',
  ],

  [
    "apps/web/src/components/messages/AskCard.tsx",
    'if (id === "deny")',
    '[data-koala-ask-action="deny"]',
  ],
  [
    "apps/web/src/components/messages/AskCard.tsx",
    "data-koala-ask-state",
    "[data-koala-ask-state]",
  ],
  // 6. An agent's menu.
  [
    "apps/web/src/pages/shell/chat/bot-context-menu.tsx",
    'data-koala-glass-menu="agent"',
    '[data-koala-glass-menu="agent"]',
  ],
  // Its «All chats» (case ba494642).
  [
    "apps/web/src/pages/shell/koala-menu.tsx",
    'data-koala-glass-menu="chats"',
    '[data-koala-glass-menu="chats"]',
  ],
  [
    "apps/web/src/pages/shell/chat/bot-context-menu.tsx",
    "<KoalaMenuMore>",
    '[data-koala-glass-menu="more"]',
  ],
  ["apps/web/src/pages/shell/chat/bot-context-menu.tsx", "{top}", "[data-koala-peek]"],
  [
    "apps/web/src/pages/shell/chat/chat-context-menu.tsx",
    "<KoalaAgentMenuTop",
    "[data-koala-peek-veil]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-roster.tsx",
    "<KoalaRowMenuKey",
    "[data-koala-row-key]",
  ],
  // 6. The original's own slot names (fragile).
  [
    "packages/ui-web/src/components/ui/context-menu.tsx",
    'data-slot="context-menu-item"',
    '[data-slot="context-menu-item"]',
  ],
  [
    "packages/ui-web/src/components/ui/context-menu.tsx",
    'data-slot="context-menu-sub-trigger"',
    '[data-slot="context-menu-sub-trigger"]',
  ],
  [
    "packages/ui-web/src/components/ui/context-menu.tsx",
    'data-slot="context-menu-separator"',
    '[data-slot="context-menu-separator"]',
  ],
  [
    "packages/ui-web/src/components/ui/context-menu.tsx",
    "data-variant={variant}",
    '[data-variant="destructive"]',
  ],
  // Corrections after the review of the first group.
  [
    "apps/web/src/pages/shell/sidebar/shell-sidebar.tsx",
    "data-koala-menu-veil",
    "[data-koala-menu-veil]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-footer.tsx",
    "data-koala-foot-wide",
    "[data-koala-foot-wide]",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-footer.tsx",
    'data-koala-menu-key="update"',
    '[data-koala-menu-key="update"]',
  ],
  [
    "apps/web/src/pages/away-summary/AwaySummaryPage.tsx",
    'data-koala-away-part="detail"',
    '[data-koala-away-part="detail"]',
  ],
  [
    "apps/web/src/pages/shell/chat/transcript.tsx",
    "data-koala-transcript-scroll",
    "[data-koala-transcript-scroll]",
  ],
  [
    "apps/web/src/pages/shell/chat/transcript.tsx",
    "data-message-id={message.id}",
    '[data-message-id^="progress:"]',
  ],
  [
    "apps/web/src/pages/shell/koala-chat-top.tsx",
    "data-koala-chat-sharing=",
    "[data-koala-chat-sharing]",
  ],
  // Barra dell'owner (22/11/2026): with the role or the team under the capsule, «Privata» goes
  // one line down instead of being drawn on them.
  [
    "apps/web/src/pages/shell/koala-chat-tags.tsx",
    'data-koala-chat-tags=""',
    "[data-koala-chat-header]:has([data-koala-chat-tags]) [data-koala-chat-sharing]",
  ],
  [
    "apps/web/src/pages/shell/koala-composer-model.tsx",
    "data-koala-model-key",
    "[data-koala-model-key]",
  ],
  // 7. The agent's card.
  [
    "apps/web/src/pages/shell/bots/bot-panel.tsx",
    "data-koala-card-view=",
    "[data-koala-card-view]",
  ],
  ["apps/web/src/pages/shell/bots/bot-panel.tsx", "data-koala-card-tabs", "[data-koala-card-tabs]"],
  ["apps/web/src/pages/shell/bots/bot-panel.tsx", "data-koala-card-rows", "[data-koala-card-rows]"],
  ["apps/web/src/pages/shell/bots/bot-panel.tsx", "data-koala-card-home", "[data-koala-card-home]"],
  ["apps/web/src/pages/shell/bots/bot-panel.tsx", "data-koala-card-head", "[data-koala-card-head]"],
  [
    "apps/web/src/pages/shell/bots/bot-panel.tsx",
    "data-koala-card-previews",
    "[data-koala-card-previews]",
  ],
  ["apps/web/src/pages/shell/bots/bot-panel.tsx", "<KoalaCardName", "[data-koala-card-name]"],
  ["apps/web/src/pages/shell/bots/bot-panel.tsx", "<KoalaCardRows", "[data-koala-card-row]"],
  [
    "apps/web/src/pages/shell/bots/bot-panel.tsx",
    "useKoalaCardHome(view, onViewChange)",
    "[data-koala-card-view]",
  ],
  ["apps/web/src/pages/shell/koala-card.tsx", "data-koala-card-group", "[data-koala-card-group]"],
  [
    "apps/web/src/pages/shell/koala-card.tsx",
    'data-koala-card-pill="state"',
    '[data-koala-card-pill="state"]',
  ],
  [
    "apps/web/src/pages/shell/resizable-side-panel.tsx",
    'aria-orientation="vertical"',
    'hr[aria-orientation="vertical"]',
  ],
  [
    "apps/web/src/pages/shell/resizable-side-panel.tsx",
    '"--panel-width": `${width}px`',
    "--panel-width: min(",
  ],
  [
    "apps/web/src/components/koala-access-panel.tsx",
    'data-testid="koala-access-entry-bar"',
    '[data-testid="koala-access-entry-bar"]',
  ],
  ["apps/web/src/pages/shell/side-panel.tsx", "data-koala-panel-box", "[data-koala-panel-box]"],
  // 7. The original's own names (fragile).
  [
    "packages/ui-web/src/components/ui/tabs.tsx",
    'data-slot="tabs-content"',
    '[data-slot="tabs-content"]',
  ],
  // The drawing's documented interface (koala-face.tsx): the tile, the large size.
  [
    "packages/ui-web/src/koala-face.tsx",
    "`rect:first-child`",
    "[data-koala-card-head] .koala-face",
  ],
  ["packages/ui-web/src/koala-face.tsx", "`data-grande`", ":not([data-grande])"],
  // 8. Settings on a phone.
  [
    "apps/web/src/pages/settings/SettingsOverlay.tsx",
    "data-koala-settings={koalaSheet.mark}",
    "[data-koala-settings]",
  ],
  [
    "apps/web/src/pages/settings/SettingsOverlay.tsx",
    "<KoalaSettingsList",
    "[data-koala-settings-list]",
  ],
  [
    "apps/web/src/pages/settings/SettingsOverlay.tsx",
    "<KoalaSettingsBack",
    '[data-koala-settings="section"]',
  ],
  // 8. The original's own names (fragile).
  [
    "apps/web/src/pages/settings/SettingsOverlay.tsx",
    'data-testid="settings-nav"',
    '[data-testid="settings-nav"]',
  ],
  [
    "apps/web/src/pages/settings/SettingsOverlay.tsx",
    'data-testid="settings-header"',
    '[data-testid="settings-header"]',
  ],
  // 9. A new agent.
  [
    "apps/web/src/pages/shell/bots/create-bot-dialog.tsx",
    "data-koala-new-agent=",
    "[data-koala-new-agent]",
  ],
  [
    "apps/web/src/pages/shell/bots/create-bot-dialog.tsx",
    "<KoalaSheetClose",
    "[data-koala-sheet-close]",
  ],
  [
    "apps/web/src/pages/shell/bots/create-bot-dialog.tsx",
    "data-koala-new-agent-koala",
    "[data-koala-new-agent-koala]",
  ],
  [
    "apps/web/src/pages/shell/bots/create-bot-dialog.tsx",
    "data-koala-new-agent-name",
    "[data-koala-new-agent-name]",
  ],
  [
    "apps/web/src/pages/shell/bots/create-bot-dialog.tsx",
    "data-koala-new-agent-cancel",
    "[data-koala-new-agent-cancel]",
  ],
  [
    "apps/web/src/pages/shell/bots/create-bot-dialog.tsx",
    "data-koala-new-agent-create",
    "[data-koala-new-agent-create]",
  ],
  // 9. The original's own names (fragile).
  [
    "packages/ui-web/src/components/ui/dialog.tsx",
    'data-slot="dialog-title"',
    '[data-slot="dialog-title"]',
  ],
  [
    "packages/ui-web/src/components/ui/dialog.tsx",
    'data-slot="dialog-header"',
    '[data-slot="dialog-header"]',
  ],
  // 10. Connections.
  [
    "apps/web/src/pages/plugins/PluginsOverlay.tsx",
    "data-koala-connections=",
    "[data-koala-connections]",
  ],
  [
    "apps/web/src/pages/plugins/PluginsOverlay.tsx",
    "data-koala-connections-actions",
    "[data-koala-connections-actions]",
  ],
  [
    "apps/web/src/pages/plugins/PluginsOverlay.tsx",
    "data-koala-connections-count",
    "[data-koala-connections-count]",
  ],
  [
    "apps/web/src/pages/plugins/PluginsOverlay.tsx",
    "data-koala-connections-templates",
    "[data-koala-connections-templates]",
  ],
  [
    "apps/web/src/pages/plugins/PluginsOverlay.tsx",
    "data-koala-connections-tools",
    "[data-koala-connections-tools]",
  ],
  [
    "apps/web/src/pages/plugins/PluginsOverlay.tsx",
    "data-koala-connections-search",
    "[data-koala-connections-search]",
  ],
  [
    "apps/web/src/pages/plugins/PluginsOverlay.tsx",
    "data-koala-connections-list",
    "[data-koala-connections-list]",
  ],
  [
    "apps/web/src/pages/plugins/PluginsOverlay.tsx",
    "data-koala-sheet-close",
    "[data-koala-connections] [data-koala-sheet-close]",
  ],
  [
    "apps/web/src/pages/plugins/add-menu.tsx",
    "data-koala-connections-add",
    "[data-koala-connections-add]",
  ],
  ["apps/web/src/pages/plugins/parts.tsx", "data-koala-tile=", "[data-koala-tile]"],
  [
    "apps/web/src/pages/plugins/parts.tsx",
    "data-koala-tile-icon",
    "[data-koala-tile] [data-koala-tile-icon]",
  ],
  [
    "apps/web/src/pages/plugins/parts.tsx",
    "data-koala-tile-name",
    "[data-koala-tile] [data-koala-tile-name]",
  ],
  ["apps/web/src/pages/plugins/parts.tsx", "data-koala-tile-action", "[data-koala-tile-action]"],
  [
    "apps/web/src/components/integrations/plugin-marketplace.tsx",
    "data-koala-tile=",
    "[data-koala-tile]",
  ],
  [
    "apps/web/src/components/integrations/plugin-marketplace.tsx",
    "data-koala-tile-note",
    "[data-koala-tile] [data-koala-tile-note]",
  ],
  [
    "apps/web/src/components/integrations/plugin-marketplace.tsx",
    "data-koala-tile-action",
    "[data-koala-tile-action]",
  ],
  // 10. The original's own names (fragile).
  [
    "apps/web/src/pages/plugins/PluginsOverlay.tsx",
    'data-testid="integration-categories"',
    '[data-testid="integration-categories"]',
  ],
  ["packages/ui-web/src/components/ui/button.tsx", 'data-slot="button"', '[data-slot="button"]'],
  // 11. Activity and Memory.
  [
    "apps/web/src/pages/space/ActivityList.tsx",
    "data-koala-activity-section",
    '[data-koala-activity-section="attention"]',
  ],
  [
    "apps/web/src/pages/space/ActivityList.tsx",
    "data-koala-activity-title",
    "[data-koala-activity-title]",
  ],
  [
    "apps/web/src/pages/space/ActivityList.tsx",
    "data-koala-activity-day-title",
    "[data-koala-activity-day-title]",
  ],
  [
    "apps/web/src/pages/space/ActivityList.tsx",
    "data-koala-activity-row",
    "[data-koala-activity-row]",
  ],
  [
    "apps/web/src/pages/space/ActivityList.tsx",
    "data-koala-activity-text",
    "[data-koala-activity-text]",
  ],
  [
    "apps/web/src/pages/space/ActivityList.tsx",
    "data-koala-activity-line",
    "[data-koala-activity-line]",
  ],
  [
    "apps/web/src/pages/space/ActivityList.tsx",
    "data-koala-activity-what",
    "[data-koala-activity-what]",
  ],
  [
    "apps/web/src/pages/space/ActivityList.tsx",
    "data-koala-activity-who",
    "[data-koala-activity-who]",
  ],
  [
    "apps/web/src/pages/space/ActivityList.tsx",
    "data-koala-activity-when",
    "[data-koala-activity-when]",
  ],
  [
    "apps/web/src/pages/space/ActivityList.tsx",
    "data-koala-activity-state",
    "[data-koala-activity-state]",
  ],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory=",
    'section[data-koala-memory="list"]',
  ],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory-head",
    "[data-koala-memory-head]",
  ],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory-title",
    "[data-koala-memory-title]",
  ],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory-tabs",
    "[data-koala-memory-tabs]",
  ],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory-search",
    "[data-koala-memory-search]",
  ],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory-group",
    "[data-koala-memory-group]",
  ],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory-folder",
    "[data-koala-memory-folder]",
  ],
  [
    "apps/web/src/pages/memory/MemoryPage.tsx",
    "data-koala-memory-sheet",
    "[data-koala-memory-sheet]",
  ],
  [
    "apps/web/src/components/koala-use-origin.tsx",
    "data-koala-use-origin",
    "[data-koala-use-origin]",
  ],
  // 12. A wide screen: the list column.
  [
    "apps/web/src/pages/shell/sidebar/shell-sidebar.tsx",
    'data-koala-menu={isMobile ? "page" : "column"}',
    '[data-koala-menu="column"]',
  ],
  [
    "apps/web/src/pages/shell/sidebar/shell-sidebar.tsx",
    'data-collapsed={collapsed ? "true" : "false"}',
    ':not([data-collapsed="true"])',
  ],
  ["apps/web/src/pages/shell/koala-look.tsx", "data-koala-full-screen", "[data-koala-full-screen]"],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-header.tsx",
    'data-koala-menu-key="collapse"',
    '[data-koala-menu-key="collapse"]',
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-footer.tsx",
    "data-koala-foot-wide",
    "[data-koala-foot-wide] {",
  ],
  [
    "apps/web/src/pages/shell/sidebar/sidebar-footer.tsx",
    "data-koala-menu-connect",
    "[data-koala-menu-foot]",
  ],
  [
    "apps/web/src/pages/shell/bots/bot-panel.tsx",
    "data-koala-card-computer-off",
    "[data-koala-card-computer-off]",
  ],
  // Mac: the chat head's start (review of groups 2-3, point 7).
  [
    "apps/web/src/pages/shell/chat/chat-header.tsx",
    "data-koala-chat-header-start",
    "[data-koala-chat-header-start]",
  ],
  // 12. The original's own names (fragile).
  [
    "packages/ui-web/src/components/ui/sidebar.tsx",
    'data-slot="sidebar-inner"',
    '[data-slot="sidebar-inner"]',
  ],
  // 12. A wide screen: the settings window.
  [
    "apps/web/src/pages/koala-settings-sheet.tsx",
    '"window" as const',
    '[data-koala-settings="window"]',
  ],
  [
    "apps/web/src/pages/settings/SettingsOverlay.tsx",
    "data-koala-settings-item",
    "[data-koala-settings-item]",
  ],
  [
    "apps/web/src/pages/settings/SettingsOverlay.tsx",
    "data-koala-settings-head",
    "[data-koala-settings-head]",
  ],
  [
    "apps/web/src/pages/settings/SettingsOverlay.tsx",
    "data-koala-settings-close",
    "[data-koala-settings-close]",
  ],
  [
    "apps/web/src/pages/settings/SettingsOverlay.tsx",
    "data-koala-settings-scroll",
    '[data-koala-settings-scroll=""]',
  ],
  [
    "apps/web/src/components/settings/SettingsRows.tsx",
    "data-koala-settings-card",
    "[data-koala-settings-card]",
  ],
  [
    "apps/web/src/components/settings/SettingsRows.tsx",
    "data-koala-settings-group-title",
    "[data-koala-settings-group-title]",
  ],
  [
    "apps/web/src/components/settings/SettingsRows.tsx",
    "data-koala-settings-row",
    "[data-koala-settings-row]",
  ],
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

describe("koala-chat-viewport.css, the chat on a phone (spazi con la tastiera aperta, 22/11/2026)", () => {
  const frame = read("apps/web/src/pages/shell/koala-chat-viewport.css");
  const rules = frame.replace(/\/\*[\s\S]*?\*\//g, "");

  it("lets the messages pass under the head, and fades them there", () => {
    // The head is laid over the messages by its own classes: nothing puts it back in the flow.
    expect(rules).not.toMatch(/\[data-koala-chat-header\] \{[^}]*position: relative/);
    expect(read("apps/web/src/pages/shell/chat/chat-header.tsx")).toMatch(
      /data-koala-chat-header\s+className="pointer-events-none absolute inset-x-0 top-0/,
    );
    expect(rules).toMatch(
      /\.koala-chat-viewport \[data-koala-transcript\]::before \{[^}]*height: calc\(var\(--koala-head, 68px\) \+ 28px\);[^}]*linear-gradient\(/,
    );
    expect(rules).toMatch(
      /\.koala-chat-viewport \[data-testid="transcript"\] \{[^}]*padding-top: var\(--koala-head, 68px\);/,
    );
  });

  it("keeps room for the head's rows: the name alone, with the role, the pill, or both", () => {
    const room = (selector: string) =>
      new RegExp(
        `${selector}\\s*~ \\[data-koala-transcript\\] \\{\\s*--koala-head: (\\d+)px;`,
      ).exec(rules)?.[1];
    expect(room("\\.koala-chat-viewport \\[data-koala-chat-header\\]")).toBe("68");
    expect(
      room(
        "\\.koala-chat-viewport:not\\(\\[data-koala-keyboard\\]\\)\\s*\\[data-koala-chat-header\\]:has\\(\\[data-koala-chat-tags\\]\\)",
      ),
    ).toBe("96");
    expect(
      room(
        "\\.koala-chat-viewport:not\\(\\[data-koala-keyboard\\]\\)\\s*\\[data-koala-chat-header\\]:has\\(\\[data-koala-chat-sharing\\]\\)",
      ),
    ).toBe("100");
    expect(
      room(
        "\\.koala-chat-viewport:not\\(\\[data-koala-keyboard\\]\\)\\s*\\[data-koala-chat-header\\]:has\\(\\[data-koala-chat-tags\\]\\):has\\(\\[data-koala-chat-sharing\\]\\)",
      ),
    ).toBe("128");
  });

  it("with the keyboard up: one row of head, and no row for what floats", () => {
    expect(rules).toMatch(
      /\.koala-chat-viewport\[data-koala-keyboard="open"\] \[data-koala-chat-tags\],\s*\.koala-chat-viewport\[data-koala-keyboard="open"\] \[data-koala-chat-sharing\] \{\s*display: none;/,
    );
    // «Vai in fondo» floats: it is never put in a row of its own.
    expect(rules).not.toMatch(/\[data-koala-jump-latest\][^{]*\{[^}]*position: static/);
    expect(rules).toMatch(/\.koala-chat-viewport \[data-koala-jump-latest\] \{\s*bottom: 10px;/);
    // The field rests 8 above the edge that is left.
    expect(rules).toMatch(
      /\.koala-chat-viewport \[data-koala-chat-composer\] \[data-koala-composer\] \{\s*padding-bottom: 8px;/,
    );
    // The eye of Johnny's notice: 28 to the eye, 44 to the finger.
    expect(rules).toMatch(/\[data-koala-johnny-sign\] \{[^}]*width: 28px;[^}]*height: 28px;/);
    expect(rules).toMatch(/\[data-koala-johnny-sign\]::before \{[^}]*inset: -8px;/);
  });

  it("reads the keyboard only from the frame's own mark, and stays clear of what emptied the chat on an iPhone", () => {
    // One place says the keyboard is up (koala-chat-viewport.tsx); the rules hang from its mark.
    expect(read("apps/web/src/pages/shell/koala-chat-viewport.tsx")).toContain(
      'data-koala-keyboard={keyboardOpen ? "open" : undefined}',
    );
    // Ritocco D of the reply sheet: no `:has()` on the whole chat, nothing on the scroller.
    expect(rules).not.toMatch(/\.koala-chat-viewport[^\s{]*:has\(/);
    expect(rules).not.toMatch(
      /\[data-koala-transcript-scroll\][^{]*\{[^}]*(opacity|translate|transform|filter)/,
    );
    expect(rules).not.toContain("content-visibility");
  });

  it("keeps a long name between the keys of the head on a narrow phone", () => {
    expect(rules).toMatch(
      /\.koala-chat-viewport \[data-koala-chat-title\] > \* \{\s*max-width: 100%;/,
    );
    // And the keys stand on the name's line, not in the middle of name, role and pill.
    expect(rules).toMatch(
      /\.koala-chat-viewport \[data-koala-chat-header\] \{\s*align-items: start;/,
    );
    // The name itself is cut by its own class.
    expect(read("apps/web/src/pages/shell/chat/chat-header.tsx")).toMatch(
      /data-koala-name\s+className="block truncate/,
    );
  });

  it("moves the windows of the rest of the app above the keyboard, by places and sizes only", () => {
    const start = rules.search(/@media \(max-width: 767px\) \{\s*html\[data-koala-keyboard/);
    expect(start).toBeGreaterThan(-1);
    const room = rules.slice(start);
    // Mounted once at the root, and each bottom window carries its mark.
    expect(read("apps/web/src/main.tsx")).toContain("<KoalaKeyboardRoom />");
    expect(read("apps/web/src/components/koala-access-ui.tsx")).toContain(
      'data-koala-window-sheet=""',
    );
    expect(read("apps/web/src/pages/shell/koala-check-dialog.tsx")).toContain(
      'data-koala-window-sheet=""',
    );
    for (const mark of [
      "[data-koala-window-sheet]",
      "[data-koala-new-agent]",
      "[data-koala-settings]",
      "[data-koala-connections][data-koala-window]",
    ])
      expect(room).toContain(`html[data-koala-keyboard="open"] ${mark}`);
    expect(room).toMatch(
      /\[data-koala-connections\]\[data-koala-window\] \{\s*bottom: var\(--koala-keyboard-gap, 0px\);\s*max-height: calc\(var\(--koala-visible-height, 100dvh\) - 12px\);/,
    );
    // The centred windows: in the middle of what is in view, the bottom ones left out.
    expect(room).toMatch(
      /\[data-slot="dialog-content"\]\[class~="top-1\/2"\]:not\(\s*\[data-koala-window-sheet\],\s*\[data-koala-new-agent\],\s*\[data-koala-settings\],\s*\[data-koala-connections\]\s*\) \{\s*top: calc\(var\(--koala-visible-top, 0px\) \+ var\(--koala-visible-height, 100dvh\) \/ 2\);/,
    );
    // Never every window: one that says its own place has lost the shared `top-1/2` (the
    // classes are merged), and a full-screen page must not be pushed down by half a screen.
    expect(room).not.toMatch(/\[data-slot="dialog-content"\](?!\[class~="top-1\/2"\])/);
    expect(read("packages/ui-web/src/components/ui/dialog.tsx")).toMatch(
      /cva\(\s*"fixed top-1\/2 left-1\/2 /,
    );
    expect(read("packages/ui-web/src/lib/utils.ts")).toContain("twMerge(clsx(inputs))");
    for (const file of [
      "apps/web/src/components/billing/SubscriptionGate.tsx",
      "apps/web/src/pages/settings/PeerMessagesOverlay.tsx",
    ])
      expect(read(file)).toMatch(/className="inset-0 top-0 left-0 /);
    // The list's search, a page beside the chat.
    expect(room).toMatch(
      /\[data-koala-menu-key="search"\] \{\s*bottom: max\(\s*16px,\s*calc\(var\(--koala-keyboard-gap, 0px\) - env\(safe-area-inset-bottom\) \+ 8px\)\s*\);/,
    );
    expect(room).toMatch(
      /\[data-koala-panel-box\] \{\s*padding-bottom: calc\(var\(--koala-keyboard-gap, 0px\) \+ 17px\);/,
    );
    // Only places and sizes: every property set here is one of these.
    const properties = [...room.matchAll(/^\s{4}([a-z-]+):/gm)].map((match) => match[1] ?? "");
    expect(properties.length).toBeGreaterThan(6);
    expect(
      properties.filter(
        (name) => !["bottom", "top", "max-height", "padding-bottom", "overflow-y"].includes(name),
      ),
    ).toEqual([]);
  });
});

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
    // In the Mac app, whether a window takes its clicks back from the drag band is not its
    // shape either (`-webkit-app-region`).
    const movement =
      /^(--tw-(enter|exit)-(scale|translate-[xy])|animation-(duration|timing-function)|transition(-duration|-timing-function)?|translate|opacity|-webkit-app-region)$/;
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

describe("koala-apple.css, what the review of the first group asked for", () => {
  /** The text of the rules inside `@media (width >= 480px)` blocks. */
  const from480 = [...look.matchAll(/@media \(width >= 480px\) \{([\s\S]*?)\n\}\n/g)]
    .map((block) => block[1])
    .join("\n");
  it("keeps the fades and their room to the widths where the controls float", () => {
    // Below 480px the field is in the page's flow, and the head's fade and room are kept with
    // the phone's frame (koala-chat-viewport.css): see «the chat on a phone» below.
    expect(from480).toContain("[data-koala-transcript]::before");
    expect(from480).toContain("[data-koala-transcript-scroll]");
    // Below 480px only the last 44 of the column fade, with their own room (ritocco 9).
    const outside = look
      .replace(/@media \(width >= 480px\) \{[\s\S]*?\n\}\n/g, "")
      .replace(/@media \(width < 480px\) \{[\s\S]*?\n\}\n/g, "");
    expect(outside).not.toContain("[data-koala-transcript]::before");
    expect(outside).not.toMatch(/\[data-koala-transcript-scroll\] \{/);
  });
  it("animates only a reply that is arriving", () => {
    expect(look).not.toMatch(/\n\[data-koala-frame\] \{\s*transition/);
    expect(look).toContain('[data-message-id^="progress:"] [data-koala-frame]');
  });
  it("hides from the list's foot only what the fork marks", () => {
    expect(look).not.toContain("[data-koala-menu-foot] > :not(");
  });
});

describe("koala-apple.css, what the review of groups 2 and 3 asked for", () => {
  // The first rule whose selector is exactly `selector`, as written in the file.
  const block = (selector: string) => {
    const start = look.indexOf(`\n${selector} {`);
    expect(start, `no rule ${selector}`).toBeGreaterThanOrEqual(0);
    return look.slice(start, look.indexOf("}", start));
  };

  it("never lets the hidden key of a row take a tap (phone: the tap opens the chat)", () => {
    expect(block("[data-koala-row-key]")).toContain("pointer-events: none");
    expect(look).toMatch(/\[data-koala-row-key\]:focus-visible \{[^}]*pointer-events: auto/);
    expect(look).toMatch(/:hover > \[data-koala-row-key\] \{[^}]*pointer-events: auto/);
  });

  it("keeps an agent's «All chats» as wide as its menu and inside the screen (case ba494642)", () => {
    // The list took the width of its longest title: 1253 wide on a 393 screen, it ran past the
    // right edge, covered the agent's menu and cut every title.
    const chats = block('[data-koala-glass-menu="chats"]');
    expect(chats).toContain("width: 288px;");
    expect(chats).toContain("max-width: calc(100vw - 16px);");
  });
});

describe("koala-apple.css, the sheets from the bottom and «riduci movimento»", () => {
  it("lets the sheets of settings, a new agent and connections only fade when asked", () => {
    const reduced = [
      ...look.matchAll(/@media \(prefers-reduced-motion: reduce\)[^{]*\{([\s\S]*?)\n\}/g),
    ]
      .map((match) => match[1])
      .join("\n");
    for (const sheet of [
      "[data-koala-settings]",
      "[data-koala-new-agent]",
      "[data-koala-connections][data-koala-window]",
    ]) {
      expect(reduced, sheet).toContain(sheet);
    }
    expect(reduced).toMatch(/--tw-enter-translate-y: 0;[\s\S]*--tw-exit-translate-y: 0;/);
    // The rule must come after the sheets' own slide, so it wins.
    expect(look.lastIndexOf("--tw-enter-translate-y: 100%")).toBeLessThan(
      look.lastIndexOf("@media (prefers-reduced-motion: reduce)"),
    );
  });
});

describe("koala-apple.css, the Mac app", () => {
  it("gives back their clicks to what appears over the band that drags the window", () => {
    const rule = look.slice(look.indexOf("html[data-koala-mac]\n  :is("));
    for (const part of [
      '[data-slot="popover-content"]',
      '[data-slot="dropdown-menu-content"]',
      '[data-slot="dialog-content"]',
      '[data-slot="sheet-content"]',
      "[data-sonner-toaster]",
    ])
      expect(rule.slice(0, rule.indexOf("}")), part).toContain(part);
    expect(rule.slice(0, rule.indexOf("}"))).toContain("-webkit-app-region: no-drag");
  });

  it("measures the room of the traffic lights from the physical left", () => {
    const lights = [...look.matchAll(/html\[data-koala-mac\][^{]*\{[^}]*\}/g)].map((m) => m[0]);
    expect(lights.some((rule) => rule.includes("left: 84px"))).toBe(true);
    expect(lights.some((rule) => rule.includes("inset-inline-start: 84px"))).toBe(false);
  });

  it("puts the round that opens the closed list at 84, below nothing", () => {
    expect(look).toMatch(
      /\[data-collapsed="true"\]\s*\[data-koala-menu-key="collapse"\] \{[^}]*top: 14px;[^}]*left: 84px;/,
    );
  });
});

describe("koala-apple.css, the card's panel on a wide screen", () => {
  it("is 380 wide only where the chat keeps its own 320", () => {
    const rule = look.slice(
      look.indexOf('[data-testid="side-panel"]:has([data-koala-card-view]) {'),
    );
    const body = rule.slice(0, rule.indexOf("}"));
    expect(body).toMatch(/--panel-width: min\(\s*380px/);
    expect(body).toContain("320px");
  });
});

describe("koala-apple.css, Memoria's search in a right-to-left language", () => {
  it("places the lens and the text from the start of the line, not from the left", () => {
    const lens = look.slice(look.indexOf("[data-koala-memory] [data-koala-memory-search] > svg {"));
    const field = look.slice(
      look.indexOf("[data-koala-memory] [data-koala-memory-search] > input {"),
    );
    expect(lens.slice(0, lens.indexOf("}"))).toContain("inset-inline-start: 17px");
    expect(lens.slice(0, lens.indexOf("}"))).not.toMatch(/\n\s*left: 17px/);
    expect(field.slice(0, field.indexOf("}"))).toContain("padding-inline: 44px 18px");
  });
});

describe("koala-apple.css, the answers of a request for a yes", () => {
  it("draws the no before the yes by style, leaving the original's reading order", () => {
    expect(look).toMatch(
      /\[data-koala-ask="approval"\] \[data-koala-ask-action="deny"\] \{[^}]*order: -1;/,
    );
    expect(look).toMatch(
      /\[data-koala-ask-action\]:not\(\[data-koala-ask-action="allow"\], \[data-koala-ask-action="deny"\]\) \{[^}]*order: 1;/,
    );
  });
});

describe("koala-apple.css, Leonardo's comparison of the second look", () => {
  /** The text of the rules inside the `@media (hover: none)` blocks. */
  const touch = look
    .split("@media (hover: none) {")
    .slice(1)
    .map((block) => block.slice(0, block.indexOf("\n}\n")))
    .join("\n");

  it("1. keeps a message's commands out of the column on a touch screen until a press or focus", () => {
    expect(touch).toMatch(/\[data-testid="message-hover-rail"\] \{[^}]*position: absolute;/);
    expect(touch).toMatch(
      /\[data-testid="message-hover-rail"\]:not\(:has\(> \[data-koala-open\]\)\):not\(:has\(:focus-visible\)\) \{[^}]*opacity: 0;[^}]*pointer-events: none;/,
    );
  });

  it("1b. keeps the bubble from the system's selection on a touch screen, and «Seleziona testo» selectable", () => {
    // Rispondere dal telefono (22/11/2026): a long press opens the sheet, not the selection.
    const frame =
      /\[data-message-id\]:has\(\[data-testid="message-hover-rail"\]\) \[data-testid="message-bubble-frame"\] \{[^}]*-webkit-user-select: none;[^}]*user-select: none;[^}]*-webkit-touch-callout: none;/;
    expect(touch).toMatch(frame);
    // Only on a touch screen: a wide screen still selects the text of a bubble with the mouse.
    expect(look.replaceAll(/@media \(hover: none\) \{[\s\S]*?\n\}\n/g, "")).not.toMatch(frame);
    expect(look).toMatch(
      /\[data-koala-message-text\] \{[^}]*-webkit-user-select: text;[^}]*user-select: text;[^}]*-webkit-touch-callout: default;/,
    );
    // Ritocco B: the text is drawn as in the bubble; every piece of it selects, and the keys
    // the bubble lays over a table or a block of code are not drawn.
    expect(look).toMatch(
      /\[data-koala-message-text\] \* \{[^}]*-webkit-user-select: text;[^}]*user-select: text;/,
    );
    expect(look).toMatch(
      /\[data-koala-message-text\] \[data-koala-table-tools\],\s*\[data-koala-message-text\] \.rk-chat-markdown-copy \{[^}]*display: none;/,
    );
  });

  it("1c. moves a dragged message with the finger, and springs it back unless «riduci movimento»", () => {
    expect(look).toMatch(
      /\[data-message-id\]\[data-koala-swipe\] \[data-testid="message-bubble-frame"\] \{[^}]*translate: var\(--koala-swipe, 0px\) 0;/,
    );
    expect(look).toMatch(
      /\[data-message-id\]\[data-koala-swipe="back"\] \[data-testid="message-bubble-frame"\] \{[^}]*transition: translate var\(--koala-t-spring\) var\(--koala-spring\);/,
    );
    const reduced = look.split("@media (prefers-reduced-motion: reduce) {").slice(1).join("\n");
    expect(reduced).toMatch(
      /\[data-message-id\]\[data-koala-swipe="back"\] \[data-testid="message-bubble-frame"\] \{[^}]*transition: none;/,
    );
  });

  it("1e. changes nothing in the chat while the sheet is open (ritocco D)", () => {
    // On the owner's iPhone the chat behind the sheet was not drawn. Whatever the cause was
    // among them, none of these comes back: the other messages dimmed through `:has()`, the
    // sheets' ground made clear, the chat shifted and clipped. The chat's own scroll keeps the
    // pressed message in view (koala-sheet-lift.ts).
    const rules = look.replace(/\/\*[\s\S]*?\*\//g, "");
    expect(rules).not.toContain("data-koala-pressed");
    expect(rules).not.toContain("data-koala-lifted");
    expect(rules).not.toContain("--koala-sheet-lift");
    expect(rules).not.toMatch(/\[data-slot="sheet-overlay"\][^{]*koala-message-sheet/);
    expect(rules).not.toMatch(
      /\[data-koala-transcript-scroll\][^{]*\{[^}]*(opacity|translate|filter)/,
    );
    expect(rules).not.toMatch(/\[data-koala-transcript\][^{]*\{[^}]*overflow: clip/);
    expect(rules).not.toContain("content-visibility");
    const lift = read("apps/web/src/pages/shell/chat/koala-sheet-lift.ts");
    expect(lift).toContain("chat.scrollTop");
    expect(lift).not.toMatch(/style\.(translate|transform|opacity|filter)|setAttribute/);
  });

  it("1d. gives each reaction of the sheet 44, and rings the one already given", () => {
    expect(look).toMatch(
      /\[data-koala-message-reactions\] > button \{[^}]*width: 44px;[^}]*height: 44px;/,
    );
    expect(look).toMatch(
      /\[data-koala-message-reactions\] > button\[aria-pressed="true"\] \{[^}]*box-shadow: inset 0 0 0 2px var\(--foreground\);/,
    );
    // A row's text stays on one line.
    expect(look).toMatch(
      /\[data-koala-message-sheet\] \[data-koala-card-row-label\] \{[^}]*white-space: nowrap;/,
    );
  });

  it("2. dates the chats of the capsule's menu in the grey of a time, 13", () => {
    expect(look).toMatch(
      /\[data-koala-chat-choice\] > time\[data-koala-menu-value\] \{[^}]*font-size: 13px;[^}]*color: var\(--koala-time\);/,
    );
    expect(look).toContain("--koala-time: #8a8a8a;");
    expect(look).toContain("--koala-time: #8e8e93;");
  });

  it("4. writes an activity's state in the grey of its time, never green", () => {
    for (const piece of ["when", "state"]) {
      expect(look).toMatch(
        new RegExp(`\\[data-koala-activity-${piece}\\] \\{[^}]*color: var\\(--koala-time\\);`),
      );
    }
  });

  it("7. writes what a search result is in grey words, never in capitals", () => {
    expect(look).toMatch(
      /\[data-koala-search-kind\] \{[^}]*font-size: 13px;[^}]*text-transform: none;[^}]*color: var\(--koala-time\);/,
    );
  });

  it("8 and 18. draw a section of the settings as sheet 55", () => {
    expect(look).toMatch(
      /\[data-koala-settings-edit\] \{[^}]*border-radius: 16px;[^}]*background: var\(--koala-edit\);/,
    );
    expect(look).toContain("--koala-edit: #e9e9ec;");
    expect(look).toContain("--koala-edit: #3a3a3c;");
    expect(look).toMatch(
      /\[data-koala-settings\] \[data-koala-settings-row\] \[data-slot="toggle-group"\] \{[^}]*height: 32px;/,
    );
    expect(look).toMatch(
      /\[data-koala-settings="section"\] \[data-koala-settings-card\] \{[^}]*border: 0;[^}]*border-radius: 18px;/,
    );
    expect(look).toMatch(
      /\[data-koala-settings="section"\] \[data-koala-settings-row\] \{[^}]*min-height: 52px;/,
    );
    // The focus ring stays: the boxes lose their shadow only when not focused.
    expect(look).toMatch(
      /\[data-slot="select-trigger"\]:not\(:focus-visible\) \{\s*box-shadow: none;/,
    );
  });

  it("9. fades what scrolls under the field and under the connections' search", () => {
    expect(look).toMatch(/@media \(width < 480px\) \{\s*\[data-koala-transcript\]::after \{/);
    expect(look).toMatch(
      /\[data-koala-connections\]\[data-koala-window\]::after \{[^}]*height: calc\(110px \+ env\(safe-area-inset-bottom\)\);/,
    );
  });

  it("A. draws the model choice as a card row and the agent's settings as white groups", () => {
    expect(look).toMatch(
      /\[data-koala-card-control-body\] \[id\$="-model"\] \{[^}]*font-size: 17px;/,
    );
    expect(look).toMatch(/\[data-koala-card-settings-group\] \{[^}]*border-radius: 18px;/);
    expect(look).not.toContain("data-koala-card-fold");
  });

  it("C. draws the «@» menu as a glass menu over the field, 288 and 260 wide", () => {
    expect(look).toMatch(
      /\[data-koala-composer\] > \[data-testid="mention-picker"\] \{[^}]*position: absolute;[^}]*width: 288px;/,
    );
    expect(look).toMatch(/\[data-koala-mention-row\] \{[^}]*min-height: 46px;/);
    expect(look).toMatch(/--koala-menu-chosen: rgb\(0 0 0 \/ 0\.06\);/);
    expect(look).toMatch(/--koala-menu-chosen: rgb\(255 255 255 \/ 0\.1\);/);
  });

  it("G. draws an agent waiting for the person in full text, 600", () => {
    expect(look).toMatch(
      /\[data-koala-menu\] \[data-koala-row-line\]\[data-koala-row-waiting\] \{\s*font-weight: 600;\s*color: var\(--foreground\);/,
    );
  });

  it("10. draws the account and «+» menus as the other glass menus", () => {
    const account = '[data-koala-glass-menu="account"][data-koala-touch-rows]';
    expect(look).toContain(`${account},\n[data-koala-glass-menu="create"] {\n  width: 288px;`);
    expect(look).toMatch(
      /\[data-koala-touch-rows\] > \[data-slot="button"\],\s*\[data-koala-create-row\] \{[^}]*min-height: 46px;[^}]*font-size: 17px;/,
    );
  });

  it("17. keeps the categories of Collegamenti on one row on a wide screen", () => {
    expect(look).toMatch(
      /\[data-koala-connections\] \[data-testid="integration-categories"\] \{\s*flex: 1;\s*flex-wrap: nowrap;/,
    );
  });

  // Collaudo 21/11/2026, decision of the direction: at 95% the chat's text read between the names
  // of «@» (WebKit draws no blur there); the menus' ground is now full, white or #2C2C2E.
  it("11. gives the menus a full ground, white or #2C2C2E, the chat never showing through", () => {
    expect(look).toContain("--koala-menu: #ffffff;");
    expect(look).toContain("--koala-menu: #2c2c2e;");
    expect(look).toMatch(/\n\[data-koala-glass-menu\] \{[^}]*background: var\(--koala-menu\);/);
    expect(look).not.toMatch(
      /\[data-koala-glass-menu\] \{[^}]*color-mix\(in srgb, var\(--koala-menu\) \d+%, transparent\)/,
    );
  });

  it("12. rests a reaction on the bubble's corner on a touch screen too", () => {
    expect(look).toMatch(/\[data-koala-reactions\] \{[^}]*position: absolute;[^}]*bottom: -13px;/);
    const touch = look.split("@media (hover: none) {").slice(1).join("");
    expect(touch).not.toMatch(/\[data-koala-reactions\] \{\s*position: static;/);
  });

  it("16. draws the model choice with no subscription as the other sheets", () => {
    expect(look).toMatch(
      /\[data-koala-model-choice\]\[data-side="bottom"\]:has\(\[data-koala-model-empty\]\) \{[^}]*border-radius: 30px 30px 0 0;/,
    );
    expect(look).toMatch(
      /\[data-koala-model-empty-go\] \{[^}]*height: 52px;[^}]*border-radius: 26px;/,
    );
  });

  it("13. shows the agent's last words in the long press's look, two lines at most", () => {
    expect(look).toMatch(/\[data-koala-peek-line\] \{[^}]*font-size: 16px;\s*line-height: 22px;/);
    expect(look).toMatch(/\[data-koala-peek-line\] > span \{[^}]*-webkit-line-clamp: 2;/);
  });

  it("15. leaves the new agent's name field without border or ring, the caret alone", () => {
    expect(look).toMatch(
      /\[data-koala-new-agent-name\]:focus,\s*\[data-koala-new-agent-name\]:focus-visible \{[^}]*box-shadow: none;/,
    );
  });

  it("5. fits the new-agent sheet: titles 10 and 5, a wide window at most the screen less 52", () => {
    expect(look).toMatch(
      /\[data-koala-new-agent\] \[data-testid="koala-look-rows"\] > fieldset \{[^}]*margin-block: 10px 0;/,
    );
    expect(look).toMatch(
      /\[data-koala-new-agent\] \[data-testid="koala-look-rows"\] > fieldset > legend \{[^}]*margin-bottom: 5px;/,
    );
    expect(look).toMatch(/\[data-koala-new-agent\] \{[^}]*max-height: calc\(100dvh - 52px\);/);
  });

  // Collaudo 21/11/2026 (point 7): on a phone the description under a section's title was cut on
  // one line («Quello che i tuoi agenti ricordano tra u…»); it now goes on two, centred on the keys.
  it("8. lets a section's description in the settings head go on two lines instead of cutting it", () => {
    const description =
      /\[data-koala-settings="section"\] \[data-testid="settings-header"\] \[data-slot="dialog-description"\] \{([^}]*)\}/.exec(
        look,
      )?.[1] ?? "";
    expect(description).toContain("-webkit-line-clamp: 2;");
    expect(description).not.toContain("white-space: nowrap");
    expect(look).toMatch(
      /:has\(> \[data-slot="dialog-title"\]\) \{[^}]*top: 36px;[^}]*min-height: 44px;[^}]*transform: translateY\(-50%\);/,
    );
  });

  // Collaudo 21/11/2026 (point 5): under the status bar and Safari's bar the list of sheets showed
  // the white of the page; the chat is grey to the edges. The map is near white, as the page.
  it("paints Memory's grey under the status bar and Safari's bar on a phone", () => {
    expect(look).toMatch(
      /:is\(html, body, #root\):has\(section\[data-koala-memory="list"\]\) \{[^}]*background: var\(--koala-groups\);/,
    );
  });

  // Collaudo 21/11/2026 (point 7): before the app opens («Collega un modello»), the account key
  // stood 16 from the top, under the iPhone's status bar (`fixed top-4` ignores the safe area).
  // Collaudo 21/11/2026: on a phone the two columns of «Sfoglia» in Competenze left each pack only
  // its icon and «Aggiungi»: name and description were cut to nothing. One column, as Collegamenti.
  it("gives the skill packs of Competenze one column on a phone", () => {
    expect(look).toMatch(
      /@media \(max-width: 767px\) \{\s*\[data-testid="skill-packs"\] \{\s*grid-template-columns: minmax\(0, 1fr\);/,
    );
  });

  it("keeps the account key of the pages before the app out of the status bar", () => {
    expect(look).toMatch(
      /\[data-testid="account-menu"\] \{[^}]*top: calc\(env\(safe-area-inset-top, 0px\) \+ 1rem\);[^}]*right: calc\(env\(safe-area-inset-right, 0px\) \+ 1\.5rem\);/,
    );
  });

  it("keeps every `translate` the build's minifier would drop", () => {
    // Lightning CSS (the build) removes a `translate` that a later `transform` of the same rule
    // follows: on the server the Memory selector lost its -50% and covered «+» (20/11/2026).
    const translateThenTransform = /(?:^|[;\s])translate\s*:[^;]*;[\s\S]*(?:^|[;\s])transform\s*:/;
    const rules = look.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]*)\{([^{}]*)\}/g);
    const dropped = [...rules]
      .filter(([, , body = ""]) => translateThenTransform.test(body))
      .map(([, selector = ""]) => selector.trim());
    expect(dropped).toEqual([]);
  });

  it("draws Memory's head on a phone like the other pages: round keys and the centred capsule", () => {
    expect(look).toMatch(
      /\[data-koala-memory\] \[data-koala-memory-tabs\] \{[^}]*inset: 14px auto auto 50%;[^}]*transform: translateX\(-50%\);/,
    );
    expect(look).toMatch(
      /\[data-koala-memory="map"\] \[data-koala-memory-head\] \{[^}]*height: 68px;[^}]*padding: 14px 16px 10px;/,
    );
    // The key's icon in the middle, 21 with a 2 stroke like every round glass key; the first
    // look's 20 and 1.6 (koala-theme.css) and the original's flex row stay for a wide screen.
    expect(look).toMatch(
      /\[data-koala-memory\] \[data-koala-memory-head\] > \[data-koala-glass="round"\] \{[^}]*display: grid;[^}]*place-items: center;[^}]*padding: 0;/,
    );
    expect(look).toMatch(
      /\[data-koala-memory\] \[data-koala-memory-head\] > \[data-koala-glass="round"\] > svg \{[^}]*width: 21px;[^}]*height: 21px;[^}]*stroke-width: 2;/,
    );
    // The open sheet's head: the same 14 from the top, no line under it. Heavier than
    // memory.css's `.memory-page.has-sheet:not(.showing-map) .memory-header`.
    expect(look).toMatch(
      /section\.memory-page\.has-sheet\[data-koala-memory="sheet"\] > \[data-koala-memory-head\] \{[^}]*height: 68px;[^}]*padding: 14px 16px 10px;[^}]*border-bottom: 0;/,
    );
  });
});

describe("koala-apple.css, the account key beside the space's pill (Progetti, 21/11/2026)", () => {
  // The space's pill opens the spaces, no longer the account menu: the account key is seen on a
  // wide screen too, at the left of the pill, as on a phone.
  const accountRules = [
    ...look.matchAll(/([^{}]*\[data-koala-menu-key="account"\][^{}]*)\{([^}]*)\}/g),
  ].map(([, selector = "", body = ""]) => ({ selector: selector.trim(), body }));

  it("never hides the account key", () => {
    expect(accountRules.length).toBeGreaterThan(0);
    for (const rule of accountRules) expect(rule.body).not.toMatch(/visibility:\s*hidden/);
  });

  it("puts the pill after the account key in the column, also beside the Mac's lights", () => {
    expect(look).toMatch(
      /\[data-koala-menu="column"\]\[data-koala-menu\]:not\(\[data-collapsed="true"\]\) \[data-koala-company\] \{[^}]*inset-inline-start: 66px;[^}]*max-width: calc\(100% - 176px\);/,
    );
    expect(look).toMatch(
      /html\[data-koala-mac\]:not\(\[data-koala-full-screen\], \[dir="rtl"\]\)\s+\[data-koala-menu="column"\]\[data-koala-menu\]:not\(\[data-collapsed="true"\]\)\s+\[data-koala-company\] \{[^}]*left: 136px;/,
    );
  });

  it("keeps a space's name of 15 letters whole in the column's pill (integrazione 21/11)", () => {
    // 15 semibold as on the Mac, no arrow, 8 and 12 around: 126 of 184 are the name's.
    const column = String.raw`\[data-koala-menu="column"\]\[data-koala-menu\]:not\(\[data-collapsed="true"\]\)\s+\[data-koala-company\]`;
    expect(look).toMatch(new RegExp(`${column} \\{\\s*padding-inline: 8px 12px;\\s*gap: 8px;`));
    expect(look).toMatch(new RegExp(`${column}\\s+\\[data-koala-name\\] \\{\\s*font-size: 15px;`));
    expect(look).toMatch(new RegExp(`${column}\\s+> svg:last-child \\{\\s*display: none;`));
  });

  it("gives the pill the folding key's room only while that key is hidden (rifinitura)", () => {
    // With a mouse the key shows while the column is pointed at; the pill then ends before it.
    expect(look).toMatch(
      /:not\(\s*:hover,\s*:has\(\[data-koala-menu-key="collapse"\]:focus-visible\)\s*\)\s+\[data-koala-company\] \{\s*max-width: calc\(100% - 132px\);/,
    );
  });
});
