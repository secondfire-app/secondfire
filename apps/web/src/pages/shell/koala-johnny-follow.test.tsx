// @vitest-environment jsdom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@lingui/react/macro", () => {
  const t = (parts: TemplateStringsArray | { message: string }, ...values: unknown[]) =>
    "message" in parts ? parts.message : parts.reduce((s, p, i) => s + p + (values[i] ?? ""), "");
  return {
    useLingui: () => ({ t, i18n: { locale: "it" } }),
    Trans: ({ children }: { children: import("react").ReactNode }) => children,
  };
});
vi.mock("@rakazo/ui-web", () => ({
  Switch: ({
    checked,
    disabled,
    onCheckedChange,
    id,
  }: {
    checked: boolean;
    disabled?: boolean;
    onCheckedChange: (value: boolean) => void;
    id: string;
  }) => (
    <input
      id={id}
      type="checkbox"
      checked={checked}
      disabled={disabled}
      onChange={(event) => onCheckedChange(event.target.checked)}
    />
  ),
}));
type Follow = { available: boolean; follows: boolean; canChange: boolean };
const api = vi.hoisted(() => ({
  follow: { data: undefined as Follow | undefined },
  asked: [] as unknown[],
  set: vi.fn(),
  setQueryData: vi.fn(),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: unknown) => {
    api.asked.push(options);
    return api.follow;
  },
  useQueryClient: () => ({ setQueryData: api.setQueryData }),
}));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaJohnnyFollow: {
      get: {
        queryOptions: (options: unknown) => options,
        queryKey: (options: { input: { threadId: string } }) => ["follow", options.input.threadId],
      },
    },
  }),
}));
vi.mock("../../lib/query/space-rpc", () => ({
  useSpaceRpc: () => ({ koalaJohnnyFollow: { set: api.set } }),
}));

const { KoalaJohnnyFollowNotice, KoalaJohnnyFollowSwitch } = await import("./koala-johnny-follow");

const cleanups: (() => void)[] = [];
beforeEach(() => {
  api.set.mockReset();
  api.setQueryData.mockReset();
  api.asked.length = 0;
});
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await act(cleanup);
});
async function render(node: import("react").ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  await act(async () => root.render(node));
  return container;
}
const box = (container: HTMLElement) => container.querySelector("input") as HTMLInputElement;

it("says in the chat that Johnny follows it, and nothing when he does not", async () => {
  api.follow = { data: { available: true, follows: true, canChange: false } };
  expect((await render(<KoalaJohnnyFollowNotice threadId="chat-1" />)).textContent).toBe(
    "Johnny follows this chat: he answers even without being named",
  );
  api.follow = { data: { available: true, follows: false, canChange: true } };
  expect((await render(<KoalaJohnnyFollowNotice threadId="chat-1" />)).textContent).toBe("");
  // Without a chat nothing is asked.
  api.follow = { data: undefined };
  await render(<KoalaJohnnyFollowNotice threadId={undefined} />);
  expect(api.asked.at(-1)).toMatchObject({ enabled: false });
});

it("offers the switch only where Johnny is among the people of the chat", async () => {
  api.follow = { data: { available: false, follows: false, canChange: false } };
  expect((await render(<KoalaJohnnyFollowSwitch threadId="chat-1" />)).textContent).toBe("");
});

it("lets who opened the chat turn it on, and says what changes", async () => {
  api.follow = { data: { available: true, follows: false, canChange: true } };
  const container = await render(<KoalaJohnnyFollowSwitch threadId="chat-1" />);
  expect(container.textContent).toContain("Johnny follows this chat");
  expect(container.textContent).toContain("even without @Johnny");
  expect(container.textContent).toContain("answers only when you name it with @");
  api.set.mockResolvedValueOnce({ available: true, follows: true, canChange: true });
  await act(async () => box(container).click());
  expect(api.set).toHaveBeenCalledWith({ threadId: "chat-1", enabled: true });
  expect(api.setQueryData).toHaveBeenCalledWith(["follow", "chat-1"], {
    available: true,
    follows: true,
    canChange: true,
  });
});

it("shows it to the others without letting them change it, and says a failed change", async () => {
  api.follow = { data: { available: true, follows: true, canChange: false } };
  const locked = await render(<KoalaJohnnyFollowSwitch threadId="chat-1" />);
  expect(box(locked).disabled).toBe(true);
  expect(locked.textContent).toContain(
    "Only the person who opened the chat or an administrator can change it.",
  );
  api.follow = { data: { available: true, follows: false, canChange: true } };
  const container = await render(<KoalaJohnnyFollowSwitch threadId="chat-1" />);
  api.set.mockRejectedValueOnce(new Error("offline"));
  await act(async () => box(container).click());
  expect(container.querySelector('[role="alert"]')?.textContent).toBe(
    "Could not change this setting. Try again.",
  );
});
