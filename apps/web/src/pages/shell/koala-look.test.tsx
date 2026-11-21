// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  KoalaEmptyPage,
  KoalaHead,
  KoalaProductMark,
  koalaAgentsHeading,
  koalaFrameMarks,
  koalaSpaceLabel,
} from "./koala-look";

describe("koalaSpaceLabel", () => {
  it("shows «Agenti» only for the original's default name", () => {
    expect(koalaSpaceLabel("Personal", "Agenti")).toBe("Agenti");
    expect(koalaSpaceLabel("Officine Rossi", "Agenti")).toBe("Officine Rossi");
    expect(koalaSpaceLabel("personal", "Agenti")).toBe("personal");
  });
});

describe("koalaAgentsHeading", () => {
  it("shows «Agenti» for a space that still has the original's default name", () => {
    const group = { title: "Personal", spaceName: "Personal", sectionId: null, key: "a" };
    expect(koalaAgentsHeading(group, "Agenti")).toEqual({
      ...group,
      title: "Agenti",
      spaceName: "Agenti",
    });
    // The saved group is not changed.
    expect(group.title).toBe("Personal");
  });
  it("keeps a section's own title under the default space", () => {
    const group = { title: "Clienti", spaceName: "Personal", sectionId: "s1" };
    expect(koalaAgentsHeading(group, "Agenti")).toEqual({ ...group, spaceName: "Agenti" });
  });
  it("never renames a section a person called «Personal»", () => {
    const section = { title: "Personal", spaceName: "Personal", sectionId: "s1" };
    expect(koalaAgentsHeading(section, "Agenti").title).toBe("Personal");
    // With several spaces the title is the space and the section is the subtitle.
    const listed = { ...section, subtitle: "Personal" };
    expect(koalaAgentsHeading(listed, "Agenti")).toMatchObject({
      title: "Agenti",
      subtitle: "Personal",
    });
  });
  it("keeps the name a person gave to a space", () => {
    const named = { title: "Officine Rossi", spaceName: "Officine Rossi", sectionId: null };
    expect(koalaAgentsHeading(named, "Agenti")).toBe(named);
  });
});

describe("koalaFrameMarks", () => {
  const text = { kind: "text", text: "ciao" } as never;
  it("marks who wrote a plain message", () => {
    expect(koalaFrameMarks({ role: "user", blocks: [text] }, false, false)).toEqual({
      "data-koala-frame": "user",
    });
    expect(koalaFrameMarks({ role: "bot", blocks: [text] }, false, false)).toEqual({
      "data-koala-frame": "agent",
    });
  });
  it("marks a message with a card, which takes the chat's width", () => {
    const draft = { kind: "text", text: "x", koalaEmailDraft: { to: [], subject: "", body: "" } };
    for (const block of [{ kind: "page" }, { kind: "computer" }, { kind: "app_connect" }, draft])
      expect(
        koalaFrameMarks({ role: "bot", blocks: [text, block as never] }, false, false),
      ).toEqual({ "data-koala-frame": "agent", "data-koala-card": "" });
    expect(koalaFrameMarks({ role: "bot", blocks: [text] }, false, true)).toHaveProperty(
      "data-koala-card",
    );
  });
  it("leaves receipts and question cards to the original's own width", () => {
    expect(koalaFrameMarks({ role: "bot", blocks: [text] }, true, false)).toEqual({});
    for (const kind of ["ask", "mcp_approval"])
      expect(koalaFrameMarks({ role: "bot", blocks: [{ kind } as never] }, false, false)).toEqual(
        {},
      );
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
  it("puts the company's capsule on a wide screen too", async () => {
    window.matchMedia = vi.fn(
      () =>
        ({
          matches: true,
          addEventListener() {},
          removeEventListener() {},
        }) as unknown as MediaQueryList,
    );
    // Koala fork, progetti: the pill reads the space's projects and opens the settings by address.
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter>
            <KoalaProductMark />
          </MemoryRouter>
        </QueryClientProvider>,
      ),
    );
    expect(host.querySelector("[data-koala-company]")).not.toBeNull();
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
