// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
    "message" in parts ? parts.message : parts.reduce((s, p, i) => s + p + (values[i] ?? ""), "");
  return {
    useLingui: () => ({ t, i18n: { locale: "it" } }),
    Trans: ({ children }: { children: import("react").ReactNode }) => children,
  };
});
vi.mock("lucide-react", () => ({ Eye: () => null }));
vi.mock("../../components/koala-access-ui", () => ({
  KoalaAccessDialog: ({
    title,
    children,
    onClose,
  }: {
    title: import("react").ReactNode;
    children: import("react").ReactNode;
    onClose: () => void;
  }) => (
    <div role="dialog">
      <h2>{title}</h2>
      {children}
      <button type="button" data-testid="close-sheet" onClick={onClose}>
        close
      </button>
    </div>
  ),
}));
const api = vi.hoisted(() => ({
  review: { data: undefined as { enabled: boolean } | undefined },
  follow: { data: undefined as { follows: boolean } | undefined },
  asked: [] as Array<{ key: string; enabled?: boolean }>,
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: { key: string; enabled?: boolean }) => {
    api.asked.push(options);
    return options.key === "review" ? api.review : api.follow;
  },
}));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaJohnnyReview: { get: { queryOptions: () => ({ key: "review" }) } },
    koalaJohnnyFollow: {
      get: { queryOptions: (options: object) => ({ key: "follow", ...options }) },
    },
  }),
}));

const { KoalaJohnnyChatNotice } = await import("./koala-johnny-chat-notice");

const cleanups: (() => void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await act(cleanup);
  api.asked.length = 0;
});
async function render(props: { threadId: string | undefined } = { threadId: "chat-1" }) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  await act(async () => root.render(<KoalaJohnnyChatNotice threadId={props.threadId} />));
  return container;
}
const capsule = (container: HTMLElement) =>
  container.querySelector('[data-testid="koala-johnny-chat-notice"] button') as HTMLButtonElement;
const sheet = (container: HTMLElement) => container.querySelector('[role="dialog"]');

it("shows nothing when Johnny neither reads nor follows the chat", async () => {
  api.review = { data: { enabled: false } };
  api.follow = { data: { follows: false } };
  expect((await render()).textContent).toBe("");
  api.review = { data: undefined };
  api.follow = { data: undefined };
  expect((await render()).textContent).toBe("");
});

it.each([
  [true, true, "Johnny reads and follows this chat"],
  [true, false, "Johnny reads this chat"],
  [false, true, "Johnny follows this chat"],
])("is one short line (reads %s, follows %s)", async (reads, follows, label) => {
  api.review = { data: { enabled: reads } };
  api.follow = { data: { follows } };
  const container = await render();
  // One capsule, one row: the text never wraps and is cut inside the capsule if it must.
  expect(container.querySelectorAll("button")).toHaveLength(1);
  expect(capsule(container).textContent).toBe(label);
  const text = capsule(container).querySelector("span") as HTMLElement;
  expect(text.className).toContain("whitespace-nowrap");
  expect(text.className).toContain("truncate");
  // The line is as tall as the capsule, so the cut never clips the tails of «g» and «q».
  expect(text.className).toContain("leading-6");
  expect(capsule(container).className).toContain("h-6");
  // No band across the screen: the row around the capsule lets touches through.
  expect(capsule(container).parentElement?.className).toContain("pointer-events-none");
  expect(sheet(container)).toBeNull();
});

it("opens a small sheet with the full explanations, and only the sheet closes", async () => {
  api.review = { data: { enabled: true } };
  api.follow = { data: { follows: true } };
  const container = await render();
  await act(async () => capsule(container).click());
  expect(sheet(container)?.textContent).toContain("Johnny in this chat");
  expect(sheet(container)?.textContent).toContain(
    "Johnny (technical support) reads this chat to find errors",
  );
  expect(sheet(container)?.textContent).toContain("private ones too, in read only");
  expect(sheet(container)?.textContent).toContain(
    "Johnny follows this chat: he answers even without being named",
  );
  expect(sheet(container)?.textContent).toContain("even without @Johnny");
  await act(async () =>
    (container.querySelector('[data-testid="close-sheet"]') as HTMLButtonElement).click(),
  );
  expect(sheet(container)).toBeNull();
  // The notice itself stays: it has no way to be dismissed.
  expect(capsule(container).textContent).toBe("Johnny reads and follows this chat");
});

it("explains only what applies", async () => {
  api.review = { data: { enabled: false } };
  api.follow = { data: { follows: true } };
  const container = await render();
  await act(async () => capsule(container).click());
  expect(sheet(container)?.textContent).not.toContain("to find errors");
  expect(sheet(container)?.textContent).toContain("he answers even without being named");
});

it("in a group, or with no chat, only says that Johnny reads", async () => {
  api.review = { data: { enabled: true } };
  api.follow = { data: { follows: true } };
  const container = await render({ threadId: undefined });
  expect(capsule(container).textContent).toBe("Johnny reads this chat");
  expect(api.asked.find((options) => options.key === "follow")).toMatchObject({ enabled: false });
});
