// @vitest-environment jsdom
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import { KoalaAccessNotice } from "./koala-access-notices";
import { koalaOwnerCompany } from "./koala-access-test-support";

vi.mock("@lingui/react/macro", async (original) => ({
  ...(await original<typeof import("@lingui/react/macro")>()),
  Trans: ({ children }: { children: ReactNode }) => children,
}));

it("shows every recorded policy change with its author, date and named readers, then dismisses only that notice", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  const dismiss = vi.fn(async () => {});
  try {
    await act(async () =>
      root.render(
        <KoalaAccessNotice
          notice={{
            id: "history",
            noticeId: "notice",
            policy: "owner_and_admins",
            changedByName: "Marta",
            changedByUserId: "owner",
            createdAt: "2026-11-16T10:00:00.000Z",
          }}
          company={{
            ...koalaOwnerCompany,
            people: [
              {
                userId: "owner",
                name: "Marta",
                email: "marta@example.test",
                role: "owner",
                teamIds: [],
                ledTeamIds: [],
              },
              {
                userId: "companyAdmin",
                name: "Elena",
                email: "elena@example.test",
                role: "companyAdmin",
                teamIds: [],
                ledTeamIds: [],
              },
            ],
          }}
          onDismiss={dismiss}
        />,
      ),
    );
    expect(host.textContent).toContain("Marta");
    expect(host.textContent).toContain("Elena");
    expect(host.textContent).toContain("2026");
    expect(host.textContent).toContain("earlier messages keep the previous rule");
    await act(async () => host.querySelector("button")!.click());
    expect(dismiss).toHaveBeenCalledExactlyOnceWith("notice");
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
