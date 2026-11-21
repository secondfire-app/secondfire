// @vitest-environment jsdom

import type { KoalaJohnnyReviewSettingDto } from "@rakazo/contracts";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@lingui/react/macro", () => ({
  Trans: ({ children }: { children: import("react").ReactNode }) => children,
}));
const api = vi.hoisted(() => ({
  status: { data: undefined as KoalaJohnnyReviewSettingDto | undefined },
  options: [] as unknown[],
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: (options: unknown) => {
    api.options.push(options);
    return api.status;
  },
}));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaJohnnyReview: { get: { queryOptions: () => ({ queryKey: ["johnny-review"] }) } },
  }),
}));

const { KoalaJohnnyReviewNotice } = await import("./koala-johnny-review-notice");

const cleanups: (() => void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await act(cleanup);
});
async function render() {
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  cleanups.push(() => {
    root.unmount();
    container.remove();
  });
  await act(async () => root.render(<KoalaJohnnyReviewNotice />));
  return container;
}

/** Koala fork, Johnny revisore: nobody is read without knowing it. */
it("tells everyone in the chat that Johnny reads it while the switch is on", async () => {
  api.status = { data: { available: true, enabled: true, canManage: false } };
  const container = await render();
  expect(container.querySelector('[role="note"]')?.textContent).toBe(
    "Johnny (technical support) reads this chat to find errors",
  );
  // The line follows the switch while the chat stays open.
  expect(api.options.at(-1)).toMatchObject({ refetchInterval: 300_000 });
});

it("shows nothing while the switch is off or not yet read", async () => {
  api.status = { data: { available: true, enabled: false, canManage: true } };
  expect((await render()).textContent).toBe("");
  api.status = { data: undefined };
  expect((await render()).textContent).toBe("");
});
