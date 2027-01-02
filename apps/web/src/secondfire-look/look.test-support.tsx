import { readFileSync } from "node:fs";
import { join } from "node:path";
import { i18n } from "@lingui/core";
import type {
  BillingStatus,
  Bot,
  ChatAlert,
  DashboardCardItem,
  LabFeature,
  Me,
  Routine,
  RunActivityRow,
  Space,
} from "@secondfire/contracts";
import { localTimezone } from "@secondfire/core";
import { RENDERER_MARK } from "@secondfire/secondfire-brand/bot-colors";
import { navLinkId } from "@secondfire/secondfire-guide/nav-links";
import { BrowserRouter } from "react-router-dom";
import { expect, vi } from "vitest";
import { createQueryRoot } from "../lib/query/query-root.test-support";

export const NOW = new Date(2027, 0, 12, 14, 36);
export const at = (hour: number, minute = 0) => new Date(2027, 0, 12, hour, minute).toISOString();

export const USER = "user-1";
export const SPACE = "space-office";
export const OTHER_SPACE = "space-other";
export const SPACE_KEY = "rakazo:space-id";

export const bot = (id: string, name: string, values: Partial<Bot> = {}) =>
  ({
    id,
    name,
    description: `What ${name} does`,
    spaceId: SPACE,
    threadId: `thread-${id}`,
    color: "orange",
    status: "idle",
    threadStatus: "idle",
    unread: false,
    muted: false,
    pinned: false,
    snoozedUntil: null,
    archivedAt: null,
    sectionId: null,
    parentBotId: null,
    preview: "",
    updatedAt: at(9),
    createdAt: at(9),
    canEdit: true,
    ...values,
  }) as Bot;

export const card = (from: Bot, title: string, values: Partial<DashboardCardItem> = {}) =>
  ({
    id: `message-${from.id}:0`,
    messageId: `message-${from.id}`,
    blockIndex: 0,
    seq: 1,
    botId: from.id,
    botName: from.name,
    threadId: from.threadId,
    groupId: null,
    runId: `run-ask-${from.id}`,
    status: "pending",
    kind: "ask",
    title,
    createdAt: at(14, 28),
    canAnswer: true,
    block: {
      kind: "ask",
      text: title,
      approvalEffectId: `effect-${from.id}`,
      actions: [
        { id: "approve", label: "Yes" },
        { id: "deny", label: "No" },
      ],
    },
    ...values,
  }) as DashboardCardItem;

export const run = (
  by: Bot,
  status: RunActivityRow["status"],
  promptSnippet: string,
  updatedAt = at(14),
) =>
  ({
    runId: `run-${by.id}`,
    botId: by.id,
    botName: by.name,
    groupId: null,
    groupName: null,
    threadId: by.threadId,
    status,
    trigger: "user",
    notificationsEnabled: true,
    promptSnippet,
    agentMessage: null,
    updatedAt,
  }) as RunActivityRow;

export const routine = (id: string, name: string, nextRunAt: string | null) =>
  ({
    id,
    name,
    prompt: name,
    crons: ["0 17 * * *"],
    timezone: "Europe/Rome",
    active: true,
    lastRunAt: null,
    nextRunAt,
    endsAt: null,
    eventFilters: {},
    createdAt: at(8),
  }) as Routine;

type Account = {
  bots?: Bot[];
  cards?: DashboardCardItem[];
  active?: RunActivityRow[];
  recent?: RunActivityRow[];
  routines?: Record<string, Routine[]>;
  labsAvailable?: LabFeature[];
  /** The account was just made, so its first steps are still to do, but for those named here. */
  firstDay?: boolean;
  doneSteps?: string[];
  /** Nothing was ever made here. */
  newcomer?: boolean;
  /** The name of a second Space, which never answers. */
  otherSpace?: string;
  /** The install published some news. */
  news?: boolean;
  /** What the account differs in. */
  account?: Partial<Me>;
  /** The install sells credits, and these are the account's. */
  billing?: Partial<BillingStatus>;
};

// The session client keeps the `fetch` it finds when it loads, so every test answers through one.
let serve: typeof fetch;
const standIn: typeof fetch = (...request) => serve(...request);

/**
 * What the app asked for, and what it is told. A test may change an answer while the page is open,
 * or give a promise for one that takes its time.
 */
export function standInServer({
  bots = [],
  cards = [],
  active = [],
  recent = [],
  routines = {},
  labsAvailable = ["dashboard"],
  firstDay = false,
  doneSteps = [],
  newcomer = false,
  otherSpace,
  news = false,
  account = {},
  billing,
}: Account) {
  const space = {
    id: SPACE,
    name: "Office",
    isDefault: true,
    shared: true,
    hasContent: !newcomer,
    bots,
    groups: [],
    botSections: [],
    externalConversations: [],
  } as unknown as Space;
  const spaces = otherSpace
    ? [space, { ...space, id: OTHER_SPACE, name: otherSpace, bots: [] }]
    : [space];
  const me = {
    userId: USER,
    name: "Mary Reed",
    email: "mary@example.com",
    spaceId: SPACE,
    timezone: localTimezone(),
    billingEnabled: billing !== undefined,
    labs: [],
    labsAvailable,
    navLinks: [
      { id: "guida", label: "Guide" },
      { id: navLinkId("secondfire-news"), label: "News" },
    ],
    accountCreatedAt: at(8),
    ...account,
  } as unknown as Me;
  const session = { user: USER };
  const answers: Record<string, (input: Record<string, string>) => unknown> = {
    me: () => ({ ...me, userId: session.user }),
    "spaces/list": () => ({ current: space, spaces, firstBotDue: newcomer }),
    "dashboard/homeSources": () => ({ mail: false, calendar: false, invoices: false }),
    "dashboard/list": ({ home }) => ({
      items: cards,
      pendingCount: cards.length,
      bots: [],
      ...(home && { home: { takeovers: [] } }),
    }),
    "runs/list": ({ filter }) => ({ runs: filter === "active" ? active : recent }),
    "routines/listForMentions": () =>
      bots.map(({ id }) => ({ botId: id, routines: routines[id] ?? [] })),
    "organizations/list": () => ({ activeOrganizationId: "org", organizations: [] }),
    "onboarding/checklist": () => ({
      eligible: firstDay,
      creditsEnabled: false,
      totalRewardCents: 0,
      earnedRewardCents: 0,
      steps: ["first_message", "connect_app", "create_routine", "second_bot"].map((id) => ({
        id,
        completed: doneSteps.includes(id),
        rewardCents: 0,
      })),
    }),
    "billing/status": () => ({ access: true, canManage: true, ...billing }),
    "collections/list": () => [],
    "trustedLinkSites/list": () => [],
    bootstrap: () => ({
      me,
      bots,
      groups: [],
      botSections: [],
      archivedBots: [],
      archivedGroups: [],
      thread: null,
      routines: [],
      spaces,
      firstBotDue: newcomer,
    }),
  };
  const requests: string[] = [];
  const calls: { path: string; space: string | null }[] = [];
  const streams = new Set<ReadableStreamDefaultController<Uint8Array>>();
  serve = async (target, init) => {
    const { pathname } = new URL(target instanceof Request ? target.url : target, location.href);
    if (pathname === "/api/auth/get-session" && !session.user) return Response.json(null);
    if (pathname === "/api/auth/get-session")
      return Response.json({
        session: { id: session.user, userId: session.user, expiresAt: "2099-01-01T00:00:00.000Z" },
        user: { id: session.user, name: "Mary Reed", email: "mary@example.com" },
      });
    if (pathname === "/api/secondfire/menu")
      return Response.json({ hasNews: news, pendingDeliveries: false });
    if (pathname === "/api/auth/capabilities")
      return Response.json({
        sso: null,
        passwordAuth: true,
        passwordReset: false,
        resetUrl: null,
        billing: billing !== undefined,
      });
    if (!pathname.startsWith("/rpc/")) return Response.json({}, { status: 404 });
    const path = pathname.slice("/rpc/".length);
    requests.push(path);
    const headers = new Headers(
      init?.headers ?? (target instanceof Request ? target.headers : undefined),
    );
    const scope = headers.get("x-rakazo-space-id");
    calls.push({ path, space: scope });
    if (scope === OTHER_SPACE) return new Promise(() => {});
    if (path === "notifications/subscribe") {
      let stream: ReadableStreamDefaultController<Uint8Array>;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          stream = controller;
          streams.add(stream);
        },
        cancel() {
          streams.delete(stream);
        },
      });
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    }
    const body = target instanceof Request ? await target.text() : init?.body?.toString();
    const answer = answers[path];
    if (!answer)
      return Response.json({ json: { code: "NOT_FOUND", message: path } }, { status: 404 });
    try {
      return Response.json({ json: await answer(body ? JSON.parse(body).json : {}) });
    } catch (error) {
      if (error instanceof TypeError) throw error;
      // A refusal, which the app does not ask again by itself.
      return Response.json({ json: { code: "FORBIDDEN", message: path } }, { status: 403 });
    }
  };
  vi.stubGlobal("fetch", standIn);
  return {
    answers,
    /** Who the server says is signed in, if anyone, from the next time the page asks. */
    session,
    requests,
    calls,
    /** Tells every open page that something changed, as the server does after a write. */
    signal(frame: { type: string; alert?: ChatAlert }) {
      const event = `event: message\ndata: ${JSON.stringify({ json: frame })}\n\n`;
      for (const stream of streams) stream.enqueue(new TextEncoder().encode(event));
    },
  };
}

const firstPaint = new Function(
  readFileSync(join(import.meta.dirname, "../../public/theme.js"), "utf8"),
);

let close = () => {};

/** A window of someone who is signed in, with the look they left it in. */
export function startWindow(look: "new" | "current" = "new") {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  Element.prototype.scrollTo ??= () => {};
  Element.prototype.scrollIntoView ??= () => {};
  vi.useFakeTimers({
    toFake: ["Date", "setTimeout", "clearTimeout"],
    now: NOW,
  });
  document.documentElement.dataset[RENDERER_MARK] = "true";
  // As this account left them when it used the app here last.
  localStorage.setItem("secondfire.look", look);
  localStorage.setItem(`secondfire.look.${USER}`, look);
}

export function endWindow() {
  close();
  // The session store detaches window listeners one second after its last subscriber leaves.
  vi.advanceTimersByTime(1_000);
  localStorage.clear();
  sessionStorage.clear();
  delete document.documentElement.dataset.look;
  window.history.replaceState(null, "", "/");
  vi.useRealTimers();
}

/** Loads the whole app at an address, as a new page does, and tells where it goes from there. */
export async function openApp(path: string) {
  close();
  window.history.replaceState(null, "", path);
  firstPaint();
  vi.resetModules();
  i18n.loadAndActivate({ locale: "en", messages: {} });
  const [{ App }, { queryClient }] = await Promise.all([
    import("../App"),
    import("../lib/query/query"),
  ]);
  const container = document.createElement("div");
  document.body.append(container);
  const root = createQueryRoot(container, queryClient);
  root.render(
    <BrowserRouter>
      <App />
    </BrowserRouter>,
  );
  close = () => {
    root.unmount();
    container.remove();
    queryClient.clear();
    close = () => {};
  };
  return () => window.location.pathname + window.location.search;
}

export const text = () => document.body.textContent ?? "";

/** Waits for all of these words to be on the page. */
export const shows = (...words: string[]) =>
  vi.waitFor(() => expect(words.filter((word) => !text().includes(word))).toEqual([]), 5_000);

/** Waits for one part of the page, by its test id. */
export const part = (id: string) =>
  vi.waitFor(() => {
    const element = shown(id);
    if (!element) throw new Error(`${id} is not on the page`);
    return element;
  }, 5_000);

export const shown = (id: string) =>
  document.querySelector<HTMLElement>(`[data-testid="${CSS.escape(id)}"]`);

/** Presses the first link, button or menu item whose name starts with these words. */
export function press(name: string) {
  const element = [...document.querySelectorAll<HTMLElement>("a, button, [role^=menuitem]")].find(
    (candidate) =>
      (candidate.getAttribute("aria-label") ?? candidate.textContent ?? "").startsWith(name),
  );
  if (!element) throw new Error(`Nothing on the page is called "${name}"`);
  element.click();
}
