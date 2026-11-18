import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { ComponentProps } from "react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { activateUiLocale } from "../../src/lib/locale/i18n";
import { MentionPicker } from "../../src/pages/shell/composer/composer-parts";
import { PersonCallText } from "../../src/pages/shell/koala-person-call-view";
import { PersonCallsContext } from "../../src/pages/shell/koala-person-calls";
import { SidebarRoster } from "../../src/pages/shell/sidebar/sidebar-roster";
import "../../src/styles.css";

// Invented space members; the production picker, bubble decoration and sidebar rows.
await activateUiLocale("it");
document.documentElement.dataset.theme =
  new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light";
const noop = () => {};
const group = {
  id: "project",
  name: "Progetto",
  unread: true,
  updatedAt: "2026-11-15T12:00:00.000Z",
  members: [],
  busy: false,
};
const rosterProps = {
  sidebarGroups: [
    {
      key: "space",
      spaceId: "fixture",
      title: "Spazio di prova",
      bots: [{ kind: "group", chat: group }],
      canOpenSpaceSettings: false,
    },
  ],
  collapsedSidebarSections: new Set(),
  bootstrapMe: { spaceId: "fixture" },
  botSections: [],
  spaces: [],
  rosterDropKey: null,
  setRosterDropKey: noop,
  rosterDropAction: () => null,
  applyRosterDrop: noop,
  openSpaceChat: noop,
  spaceMenuAnchor: { current: null },
  setSpaceMenu: noop,
  setRenameSectionTarget: noop,
  setDeleteSectionTarget: noop,
  toggleSidebarSection: noop,
  inGroup: true,
  active: undefined,
  activeGroup: group,
  botsSidebarDensity: "comfortable",
  dismissedRunErrorIds: new Set(),
  displayedRunError: null,
  draggedBotId: null,
  setDraggedBotId: noop,
  chatMenu: { menu: null, setMenu: noop, content: null, has: () => false },
  reorderRosterBot: noop,
  activeSnapshot: null,
} as unknown as ComponentProps<typeof SidebarRoster>;
const avatar =
  "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" rx="20" fill="#eac384"/><circle cx="20" cy="15" r="7" fill="#79533d"/><path d="M8 38c0-20 24-20 24 0" fill="#79533d"/></svg>',
  );
function Fixture() {
  const [read, setRead] = useState(false);
  const [picked, setPicked] = useState(1);
  return (
    <I18nProvider i18n={i18n}>
      <PersonCallsContext.Provider
        value={{ calls: [], unread: new Set(read ? [] : ["fixture:group:project"]) }}
      >
        <main
          className="min-h-screen bg-background p-4 text-foreground"
          style={{ maxWidth: 760, margin: "0 auto" }}
        >
          <h1 className="mb-4 text-heading-sm">Chiamare una persona</h1>
          <aside className="mb-5 rounded-xl bg-sidebar p-3">
            <SidebarRoster
              {...rosterProps}
              sidebarGroups={rosterProps.sidebarGroups.map((section) => ({
                ...section,
                bots: section.bots.map((item) =>
                  item.kind === "group"
                    ? {
                        ...item,
                        chat: { ...item.chat, unread: !read },
                      }
                    : item,
                ),
              }))}
            />
          </aside>
          <div
            data-testid="message-user-bubble"
            className="mb-5 max-w-full whitespace-pre-wrap wrap-anywhere rounded-2xl bg-muted px-4 py-3 text-body-lg"
          >
            <PersonCallText
              text="@Ada Rossi @Ada Rossi, potete controllare il documento?"
              meId="ada-two"
              calls={[
                { userId: "ada-one", ranges: [{ start: 0, end: 10 }] },
                { userId: "ada-two", ranges: [{ start: 11, end: 21 }] },
              ]}
            />
          </div>
          <MentionPicker
            listboxId="people"
            options={[
              { kind: "bot", id: "agent", name: "Assistente", subtitle: "Agente" },
              { kind: "group", id: "project", name: "Progetto", subtitle: "Gruppo" },
              { kind: "user", id: "giulia", name: "Giulia", subtitle: "Persona" },
              { kind: "user", id: "ada-one", name: "Ada Rossi", image: avatar },
              { kind: "user", id: "ada-two", name: "Ada Rossi", image: avatar },
              {
                kind: "user",
                id: "long",
                name: "Francesca Maria De Santis con un nome molto lungo",
                image: avatar,
              },
            ]}
            activeIndex={picked}
            onPick={(mention) => setPicked(mention.id === "ada-two" ? 2 : 1)}
            onHighlight={noop}
          />
          <button
            type="button"
            onClick={() => setRead(true)}
            className="mt-3 rounded-lg bg-accent px-4 py-2"
          >
            Segna come letta
          </button>
        </main>
      </PersonCallsContext.Provider>
    </I18nProvider>
  );
}
createRoot(document.getElementById("root")!).render(<Fixture />);
