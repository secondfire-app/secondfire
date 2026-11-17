// @vitest-environment jsdom
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KOALA_PRODUCT_NAME,
  KoalaEmptyPage,
  KoalaHead,
  KoalaProductMark,
  koalaAgentsHeading,
} from "./koala-look";

describe("koalaAgentsHeading", () => {
  const spaces = [
    { id: "first", isDefault: true },
    { id: "second", isDefault: false },
  ];
  it("shows «Agenti» for a space that still has the original's default name", () => {
    const group = { title: "Personal", spaceName: "Personal", spaceId: "first", key: "a" };
    expect(koalaAgentsHeading(group, spaces, "Agenti")).toEqual({
      ...group,
      title: "Agenti",
      spaceName: "Agenti",
    });
    // The saved group is not changed.
    expect(group.title).toBe("Personal");
  });
  it("keeps a section's own title under the default space", () => {
    const group = { title: "Clienti", spaceName: "Personal", spaceId: "first" };
    expect(koalaAgentsHeading(group, spaces, "Agenti")).toEqual({
      ...group,
      spaceName: "Agenti",
    });
  });
  it("keeps the name a person gave to a space", () => {
    const named = { title: "Officine Rossi", spaceName: "Officine Rossi", spaceId: "first" };
    expect(koalaAgentsHeading(named, spaces, "Agenti")).toBe(named);
    const second = { title: "Personal", spaceName: "Personal", spaceId: "second" };
    expect(koalaAgentsHeading(second, spaces, "Agenti")).toBe(second);
  });
  it("treats a space missing from the list as the default one", () => {
    const group = { title: "Personal", spaceName: "Personal", spaceId: "unknown" };
    expect(koalaAgentsHeading(group, [], "Agenti").title).toBe("Agenti");
  });
});

describe("the fork's shared pieces", () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    window.matchMedia = vi.fn(
      () =>
        ({
          matches: false,
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList,
    );
    host = document.createElement("div");
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });
  it("names the product on its mark and beside it", async () => {
    await act(async () => root.render(<KoalaProductMark />));
    expect(host.querySelector('svg[role="img"]')?.getAttribute("aria-label")).toBe(
      KOALA_PRODUCT_NAME,
    );
    expect(host.querySelector('span[aria-hidden="true"]')?.textContent).toBe("Koala Manager");
  });
  it("draws a head with a key on each side and the title between", async () => {
    await act(async () =>
      root.render(
        <KoalaHead
          start={<button type="button">close</button>}
          title="Legale"
          end={<button type="button">more</button>}
        />,
      ),
    );
    const parts = [...host.querySelector("[data-koala-head]")!.children];
    expect(parts.map((part) => part.textContent)).toEqual(["close", "Legale", "more"]);
  });
  it("announces an empty page with its title and sentence", async () => {
    await act(async () =>
      root.render(
        <KoalaEmptyPage icon={<svg />} title="Nessuna novità">
          Qui trovi ciò che gli agenti fanno mentre non ci sei.
        </KoalaEmptyPage>,
      ),
    );
    const page = host.querySelector('[role="status"]')!;
    expect(page.querySelector(".koala-empty-title")?.textContent).toBe("Nessuna novità");
    expect(page.querySelector(".koala-empty-sign")?.getAttribute("aria-hidden")).toBe("true");
    expect(page.querySelector(".koala-empty-text")?.textContent).toContain("mentre non ci sei");
  });
});
