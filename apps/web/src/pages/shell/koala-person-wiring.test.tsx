// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { usePersonComposerMentions } from "./koala-composer-mentions";
import { PersonCallsProvider, SavedPersonCallText, usePersonCallsData } from "./koala-person-calls";
import { SidebarRoster } from "./sidebar-roster";

const service = vi.hoisted(() => ({
  list: vi.fn(async () => [
    { messageId: "message", userId: "called", ranges: [{ start: 0, end: 4 }] },
  ]),
  unread: vi.fn(async (input: { target: { id: string } }) =>
    input.target.id === "group" ? [{ threadId: "thread", groupId: "group", botId: null }] : [],
  ),
}));
vi.mock("../../lib/rpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/rpc")>()),
  rpcForSpace: () => ({ personCalls: service }),
}));
vi.mock("@lingui/react/macro", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  Trans: ({ children }: { children: import("react").ReactNode }) => children,
}));
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});
const group = (id: string, unread = true, updatedAt = "1") => ({
  kind: "group" as const,
  id,
  chat: {
    id,
    name: id,
    unread,
    updatedAt,
    members: [],
    pinned: false,
    sectionId: null,
    status: "idle",
  },
});
const roster = (unread = true, otherRevision = "1") => [
  {
    key: "space",
    spaceId: "space",
    spaceName: "Space",
    title: "Space",
    bots: [group("group", unread), group("other", true, otherRevision)],
  },
];
const snapshot = {
  threadId: "thread",
  groupId: "group",
  messages: [{ id: "message", role: "user" }],
};
const noop = () => {};
function RealRoster({ groups, mini }: { groups: ReturnType<typeof roster>; mini: boolean }) {
  return (
    <SidebarRoster
      {...({
        sidebarGroups: groups,
        mini,
        collapsedSidebarSections: new Set(),
        bootstrapMe: { spaceId: "space" },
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
        inGroup: false,
        active: undefined,
        activeGroup: undefined,
        botsSidebarDensity: "comfortable",
        dismissedRunErrorIds: new Set(),
        displayedRunError: null,
        draggedBotId: null,
        setDraggedBotId: noop,
        chatMenu: { anchor: { current: null }, target: null, open: noop, close: noop },
        reorderRosterBot: noop,
        activeSnapshot: null,
      } as unknown as ComponentProps<typeof SidebarRoster>)}
    />
  );
}
it("wires saved calls through the provider and both real sidebar forms, refreshing only the changed chat", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const container = document.createElement("div");
  const root = createRoot(container);
  roots.push(root);
  function ShellProbe({
    unread,
    otherRevision,
    mini,
  }: {
    unread: boolean;
    otherRevision: string;
    mini: boolean;
  }) {
    const groups = roster(unread, otherRevision);
    const value = usePersonCallsData({
      userId: "called",
      spaceId: "space",
      snapshot: snapshot as never,
      roster: groups as never,
    });
    return (
      <PersonCallsProvider value={value}>
        <SavedPersonCallText text="@Ada" messageId="message" meId="called" />
        <RealRoster groups={groups} mini={mini} />
      </PersonCallsProvider>
    );
  }
  const render = async (unread = true, otherRevision = "1", mini = false) => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={client}>
          <ShellProbe unread={unread} otherRevision={otherRevision} mini={mini} />
        </QueryClientProvider>,
      );
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };
  await render();
  expect(container.querySelector('[data-person-call="called"]')).not.toBeNull();
  expect(container.querySelectorAll("[data-person-call-unread]")).toHaveLength(1);
  const calls = service.unread.mock.calls.length;
  await render(true, "2");
  expect(service.unread.mock.calls.slice(calls).map(([input]) => input.target.id)).toEqual([
    "other",
  ]);
  expect(service.list).toHaveBeenCalledTimes(1);
  await render(true, "2", true);
  expect(container.querySelectorAll("[data-person-call-unread]")).toHaveLength(1);
  await render(false, "2", true);
  expect(container.querySelectorAll("[data-person-call-unread]")).toHaveLength(0);
  expect(
    [...client.getQueryCache().getAll()].every(
      (query) => !(query.options as { refetchInterval?: unknown }).refetchInterval,
    ),
  ).toBe(true);
});
it("wires actual space members into the composer hook, excluding self and disambiguating names", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const members = vi.fn(async () => ({
    members: [
      { userId: "self", name: "Me", email: "me@koala.test", image: null },
      { userId: "ada", name: "Ada", email: "ada@koala.test", image: "/ada.png" },
    ],
  }));
  let latest: ReturnType<typeof usePersonComposerMentions>;
  function Probe() {
    latest = usePersonComposerMentions({
      userId: "self",
      spaceId: "space",
      rpc: {
        spaces: { members: { list: members } },
        routines: { listForMentions: async () => [], list: async () => [] },
        connections: { catalog: async () => [], list: async () => [] },
      },
      queries: {
        routines: {
          list: { queryOptions: () => ({ queryKey: ["routines"], queryFn: async () => [] }) },
        },
        connections: { catalog: { queryKey: () => ["connections"] }, key: () => ["connections"] },
      },
      bots: [{ id: "bot", name: "Ada" }],
      groups: [],
      inGroup: false,
      integrationsOpen: false,
      initialBotsLoaded: true,
    } as never);
    return null;
  }
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  await act(async () =>
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <Probe />
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(members).toHaveBeenCalledWith({ spaceId: "space" });
  expect(latest!.composerMentionTargets).toMatchObject([
    { kind: "bot", id: "bot" },
    { kind: "user", id: "ada", subtitle: "ada@koala.test", image: "/ada.png" },
  ]);
});

it("keeps ten results in the real composer picker, including when people are available", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { useComposerTriggers } = await import("./use-composer-triggers");
  let latest: ReturnType<typeof useComposerTriggers>;
  const targets = [
    ...Array.from({ length: 12 }, (_, index) => ({
      kind: "bot" as const,
      id: `bot-${index}`,
      name: `Agent ${index}`,
    })),
    { kind: "user" as const, id: "ada", name: "Ada" },
  ];
  function Probe() {
    latest = useComposerTriggers({
      draft: "@",
      mentionBindings: [],
      selectedMentions: [],
      mentionTargets: targets,
      getField: () => null,
      pendingCaret: { current: null },
      markEdited: noop,
      commitComposition: noop,
    });
    return null;
  }
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  await act(async () => root.render(<Probe />));
  expect(latest!.mentionOptions).toHaveLength(10);
  await act(async () => latest!.setMentionQuery("ada"));
  expect(latest!.mentionOptions.map((option) => option.id)).toEqual(["ada"]);
});
