// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("./space-availability", () => ({
  AvailabilityControl: () => null,
  AvailabilityLabel: () => null,
  reachesOtherSpaces: () => false,
  useOwnSpaces: () => [],
}));
vi.mock("../../lib/query/rpc", () => ({ rpc: {} }));
vi.mock("../../lib/integrations/mcp-connect", () => ({ connectMcpOauth: vi.fn() }));
vi.mock("@rakazo/chat-ui/web", () => ({
  useLinkFavicon: () => ({ icon: null, unusable: () => undefined }),
}));
vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({
    t: (parts: TemplateStringsArray, ...values: unknown[]) => String.raw({ raw: parts }, ...values),
  }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

const { PluginRow } = await import("./plugin-marketplace");

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const row = (props: { installed?: boolean; actionLabel?: ReactNode }) => (
  <PluginRow
    name="Planning Notes"
    description="Invented"
    installed={props.installed ?? false}
    onOpen={() => {}}
    actionLabel={props.actionLabel}
  />
);
const word = () => host.querySelector("[data-koala-tile-action]")?.textContent;

// Koala: the row is shared with the skills window, which keeps the original's words; only the
// connections window gives its own, and an added plugin is never called «Connected» there.
it("keeps «Add» and «Added» unless the window gives its own word", async () => {
  await act(async () => root.render(row({})));
  expect(word()).toBe("Add");
  await act(async () => root.render(row({ installed: true })));
  expect(word()).toBe("Added");
  await act(async () => root.render(row({ actionLabel: "Connect" })));
  expect(word()).toBe("Connect");
});
