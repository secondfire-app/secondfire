// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { RpcClient } from "../lib/query/rpc";
import { MemoryPage } from "../pages/memory/MemoryPage";

vi.mock("@lingui/react/macro", () => {
  const t = (strings: TemplateStringsArray, ...values: unknown[]) =>
    strings.reduce((text, part, index) => text + part + (values[index] ?? ""), "");
  return {
    useLingui: () => ({ t, i18n: { locale: "en" } }),
    Trans: ({ children }: { children: import("react").ReactNode }) => children,
    Plural: ({ value, one, other }: { value: number; one: string; other: string }) =>
      (value === 1 ? one : other).replace("#", String(value)),
  };
});
vi.mock("@rakazo/ui-web", () => ({ LogoAvatar: () => null }));
vi.mock("@rakazo/ui-web/hooks/use-mobile", () => ({ useIsMobile: () => false }));
vi.mock("../pages/memory/MemoryMap", () => ({ MemoryMap: () => null }));

it("removes an already-open memory and its editor after live access revocation, while preserving authorized drafts", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  let allowed = true;
  const sheet = {
    path: "legal/terms.md",
    folder: "legal",
    title: "Private terms",
    description: "Invented",
    agentName: "Legal",
    saidBy: "Owner",
    saidAt: "2026-11-16",
    updatedAt: "2026-11-16",
    revision: "1",
    links: [],
    color: "blue",
    content: "# Private terms\nInvented",
    body: "Invented",
  };
  const rpc = {
    memorySheets: {
      list: vi.fn(async () => ({ sheets: allowed ? [sheet] : [], skipped: 0 })),
      read: vi.fn(async () => {
        if (!allowed) throw { code: "FORBIDDEN" };
        return sheet;
      }),
    },
  } as unknown as RpcClient;
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<MemoryPage rpc={rpc} onOpenNavigation={() => {}} />));
    expect(host.textContent).toContain("Private terms");
    const edit = [...host.querySelectorAll("button")].find(
      (button) => button.textContent === "Edit",
    )!;
    await act(async () => edit.click());
    expect(host.querySelector("textarea")?.value).toBe(sheet.content);
    await act(async () => {
      window.dispatchEvent(new Event("koala-access:changed"));
    });
    expect(host.querySelector("textarea")?.value).toBe(sheet.content);
    allowed = false;
    await act(async () => {
      window.dispatchEvent(new Event("koala-access:changed"));
    });
    expect(host.querySelector("textarea")).toBeNull();
    expect(host.textContent).not.toContain("Private terms");
    expect(rpc.memorySheets.list).toHaveBeenCalledTimes(3);
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
