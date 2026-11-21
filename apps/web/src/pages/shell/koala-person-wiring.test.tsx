// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ComponentProps } from "react";
import { act, memo, useContext } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { usePersonComposerMentions } from "./koala-composer-mentions";
import { refreshPersonCallsOnFrame } from "./koala-person-call-cache";
import {
  PersonCallsContext,
  PersonCallsProvider,
  SavedPersonCallText,
  useComposerPeople,
  usePersonCallsData,
} from "./koala-person-calls";
import { SidebarRoster } from "./sidebar/sidebar-roster";

const service = vi.hoisted(() => ({
  list: vi.fn(async () => [
    { messageId: "message", userId: "called", ranges: [{ start: 0, end: 4 }] },
  ]),
  unread: vi.fn(async () => [
    { threadId: "thread", groupId: "group", botId: null, revision: "1:1", unread: true },
  ]),
}));
vi.mock("../../lib/query/rpc", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../lib/query/rpc")>()),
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
it("wires saved calls through the provider and both real sidebar forms, ignoring unrelated chat activity", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  // Koala: the roster asks for the screen width (the koala is larger on a phone's list).
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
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
  await vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(container.querySelector('[data-person-call="called"]')).not.toBeNull();
  });
  expect(container.querySelectorAll("[data-person-call-unread]")).toHaveLength(1);
  expect(container.querySelectorAll("[data-roster-unread-dot]")).toHaveLength(1);
  const calls = service.unread.mock.calls.length;
  await render(true, "2");
  expect(service.unread).toHaveBeenCalledTimes(calls);
  expect(service.list).toHaveBeenCalledTimes(1);
  service.unread.mockResolvedValueOnce([
    { threadId: "thread", groupId: "group", botId: null, revision: "1:1", unread: true },
    { threadId: "other-thread", groupId: "other", botId: null, revision: "1:2", unread: false },
  ]);
  await act(async () => {
    await refreshPersonCallsOnFrame(client, "called", { type: "roster" });
  });
  await render(true, "3");
  expect(service.list).toHaveBeenCalledTimes(1);
  service.unread.mockResolvedValueOnce([
    { threadId: "thread", groupId: "group", botId: null, revision: "2:4", unread: true },
  ]);
  await act(async () => {
    await refreshPersonCallsOnFrame(client, "called", { type: "roster" });
  });
  await render(true, "4");
  expect(service.list).toHaveBeenCalledTimes(2);
  expect(service.unread).toHaveBeenCalledTimes(calls + 2);

  await render(true, "2", true);
  expect(container.querySelectorAll("[data-person-call-unread]")).toHaveLength(1);
  expect(container.querySelectorAll("[data-roster-unread-dot]")).toHaveLength(1);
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
  expect(members).not.toHaveBeenCalled();
  await act(async () => {
    await latest!.onMentionOpen();
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(members).toHaveBeenCalledWith({ spaceId: "space" });
  await act(async () => {
    await latest!.onMentionOpen();
  });
  expect(members).toHaveBeenCalledTimes(1);
  vi.setSystemTime(new Date(Date.now() + 299_000));
  await act(async () => {
    await latest!.onMentionOpen();
  });
  expect(members).toHaveBeenCalledTimes(1);
  vi.setSystemTime(new Date(Date.now() + 2_000));
  await act(async () => {
    await latest!.onMentionOpen();
  });
  expect(members).toHaveBeenCalledTimes(2);
  vi.useRealTimers();
  expect(latest!.composerMentionTargets).toMatchObject([
    { kind: "bot", id: "bot" },
    { kind: "user", id: "ada", subtitle: "Person", image: "/ada.png" },
  ]);
});

// Koala fork, collaudo 21/11/2026 (point 1): with Johnny on, «@» lists him before the owner.
it.each([
  [true, ["johnny", "owner"]],
  [false, ["owner", "johnny"]],
])("puts Johnny first among the people of «@» only while he is on (%s)", async (on, order) => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const members = vi.fn(async () => ({
    members: [
      { userId: "self", name: "Me", email: "me@koala.test", image: null },
      { userId: "owner", name: "Matteo", email: "owner@koala.test", image: null },
      { userId: "johnny", name: "Johnny", email: "johnny@koala.test", image: null },
    ],
  }));
  let latest: ReturnType<typeof usePersonComposerMentions>;
  function Probe() {
    latest = usePersonComposerMentions({
      userId: "self",
      spaceId: "space",
      johnnyFirst: on,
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
    await latest!.onMentionOpen();
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  expect(
    latest!.composerMentionTargets
      .filter((target) => target.kind === "user")
      .map((target) => target.id),
  ).toEqual(order);
});

it("keeps ten original results and puts people first in the real composer picker", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const { useComposerTriggers } = await import("./composer/use-composer-triggers");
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
  expect(latest!.mentionOptions).toHaveLength(11);
  // People lead the list as soon as @ is typed; the ten original results follow untouched.
  expect(latest!.mentionOptions[0]?.id).toBe("ada");
  expect(latest!.mentionOptions.slice(1).map((option) => option.id)).toEqual(
    targets.slice(0, 10).map((target) => target.id),
  );
  await act(async () => latest!.setMentionQuery("ada"));
  expect(latest!.mentionOptions.map((option) => option.id)).toEqual(["ada"]);
});

it("keeps queries and context stable across ten shell redraws without roster signals", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  service.unread.mockResolvedValue([] as never);
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const rendered = vi.fn();
  const Bubble = memo(function Bubble() {
    const value = useContext(PersonCallsContext);
    rendered(value);
    return <SavedPersonCallText text="Ciao" messageId="ordinary" />;
  });
  function Probe({ version }: { version: number }) {
    const value = usePersonCallsData({
      userId: "called",
      spaceId: "space",
      roster: roster(true, String(version)) as never,
      snapshot: {
        ...snapshot,
        threadId: "plain",
        messages: Array.from({ length: version }, (_, n) => ({
          id: `ordinary-${n}`,
          role: "user",
        })),
      } as never,
    });
    return (
      <PersonCallsProvider value={value}>
        <Bubble />
      </PersonCallsProvider>
    );
  }
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  const render = async (version: number) => {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Probe version={version} />
        </QueryClientProvider>,
      ),
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
  };
  await render(0);
  expect(service.unread).toHaveBeenCalledTimes(1);
  const baseline = rendered.mock.calls.length;
  for (let n = 1; n <= 10; n++) await render(n);
  expect(service.unread).toHaveBeenCalledTimes(1);
  expect(service.list).not.toHaveBeenCalled();
  expect(rendered).toHaveBeenCalledTimes(baseline);
});

it("warns on failed member lookup, keeps original options and retries on the next opening", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const failure = new Error("member lookup failed");
  const members = vi
    .fn()
    .mockRejectedValueOnce(failure)
    .mockResolvedValue({
      members: [{ userId: "ada", name: "Ada", email: "ada@koala.test", image: null }],
    });
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  let latest: ReturnType<typeof useComposerPeople>;
  const rpc = { spaces: { members: { list: members } } };
  function Probe() {
    latest = useComposerPeople(rpc as never, "space", "self");
    return null;
  }
  const root = createRoot(document.createElement("div"));
  roots.push(root);
  try {
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <Probe />
        </QueryClientProvider>,
      ),
    );
    expect(members).not.toHaveBeenCalled();
    await act(async () => {
      await latest!.loadPeople();
    });
    expect(latest!.people).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("space members"), failure);
    await act(async () => {
      await latest!.loadPeople();
    });
    await vi.waitFor(async () => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(latest!.people).toHaveLength(1);
    });
    expect(members).toHaveBeenCalledTimes(2);
  } finally {
    warn.mockRestore();
    client.clear();
  }
});
