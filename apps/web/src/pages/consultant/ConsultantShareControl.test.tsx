// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { PageView } from "../../components/pages/PageView";
import { useConsultantPage } from "./ConsultantCompany";

const mocks = vi.hoisted(() => ({ change: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("@lingui/react/macro", () => ({
  useLingui: () => ({ i18n: { locale: "en" }, t: String.raw }),
  Trans: ({ children }: { children: ReactNode }) => children,
}));
vi.mock("@rakazo/ui-web", async (original) => ({
  ...(await original<object>()),
  toast: { success: mocks.success, error: mocks.error },
}));
vi.mock("../../components/pages/PageFrame", () => ({ PageFrame: () => <iframe title="page" /> }));
vi.mock("../../lib/query/space-rpc", () => ({
  useSpaceRpc: () => ({ consultantShares: { set: mocks.change } }),
}));
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    consultantShares: {
      key: () => ["shares"],
      forPage: { queryOptions: () => ({ queryKey: ["recipients"] }) },
      summary: { queryOptions: () => ({ queryKey: ["summary"] }) },
    },
  }),
}));
vi.mock("@tanstack/react-query", () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data:
      queryKey[0] === "summary"
        ? { canInvite: true }
        : [
            {
              consultantId: "consultant",
              name: "Giulia",
              email: "giulia@example.test",
              shared: false,
            },
          ],
    refetch: async () => undefined,
  }),
  useQueryClient: () => ({ invalidateQueries: async () => undefined }),
}));
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
afterEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
});
function button(text: string) {
  const found = [...document.querySelectorAll("button")].find((node) => node.textContent === text);
  expect(found, text).toBeTruthy();
  return found!;
}
it.each(["success", "error"])(
  "closes sharing with Escape while pending and still announces %s",
  async (outcome) => {
    let resolve!: () => void;
    let reject!: (error: Error) => void;
    mocks.change.mockReturnValue(
      new Promise<void>((yes, no) => {
        resolve = yes;
        reject = no;
      }),
    );
    const onOpenChange = vi.fn();
    function View() {
      const consultant = useConsultantPage("page", true);
      return (
        <PageView
          open
          title="Plan"
          document="<p>Plan</p>"
          share={null}
          shareAction={consultant.share}
          onOpenChange={onOpenChange}
        />
      );
    }
    const root = createRoot(document.body.appendChild(document.createElement("div")));
    try {
      await act(async () => root.render(<View />));
      await act(async () => button("Share with consultant").click());
      await act(async () => button("Share").click());
      expect(document.activeElement?.classList.contains("consultant-share-popover")).toBe(true);
      await act(async () =>
        document.activeElement!.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
        ),
      );
      expect(onOpenChange).not.toHaveBeenCalled();
      expect(document.querySelector(".consultant-person-row")).toBeNull();
      await act(async () =>
        outcome === "success" ? resolve() : reject(new Error("invented failure")),
      );
      expect(outcome === "success" ? mocks.success : mocks.error).toHaveBeenCalledWith(
        outcome === "success" ? "Sharing updated" : "Could not change sharing.",
      );
    } finally {
      await act(async () => root.unmount());
    }
  },
);

it("labels the invitation email as unverified in the sharing popup", async () => {
  function View() {
    return useConsultantPage("page", true).share;
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  try {
    await act(async () => root.render(<View />));
    await act(async () => button("Share with consultant").click());
    expect(document.querySelector(".consultant-person-row")?.textContent).toContain(
      "Unverified email",
    );
  } finally {
    await act(async () => root.unmount());
  }
});

it("does not swallow Escape outside the sharing popup during a pending mutation", async () => {
  let resolve!: () => void;
  mocks.change.mockReturnValue(
    new Promise<void>((yes) => {
      resolve = yes;
    }),
  );
  const outsideEscape = vi.fn();
  document.body.addEventListener("keydown", outsideEscape);
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  function View() {
    return useConsultantPage("page", true).share;
  }
  try {
    await act(async () => root.render(<View />));
    await act(async () => button("Share with consultant").click());
    await act(async () => button("Share").click());
    await act(async () =>
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
    );
    expect(outsideEscape).toHaveBeenCalledOnce();
  } finally {
    await act(async () => resolve());
    await act(async () => root.unmount());
    document.body.removeEventListener("keydown", outsideEscape);
  }
});
