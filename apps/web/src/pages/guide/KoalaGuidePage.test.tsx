// @vitest-environment jsdom
import { KOALA_GUIDE_CHAPTERS } from "@rakazo/contracts/koala-guide";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it, vi } from "vitest";
import KoalaGuidePage from "./KoalaGuidePage";

// Koala fork, Guida di Koala (21/11/2026): the page people read, from docs/guida.
vi.mock("@lingui/react/macro", async (original) => {
  const { useLingui } = await original<typeof import("@lingui/react/macro")>();
  return { useLingui, Trans: ({ children }: { children: ReactNode }) => children };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@rakazo/ui-web", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@rakazo/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: string }) => <div data-markdown="">{children}</div>,
}));
Element.prototype.scrollIntoView = vi.fn();
Element.prototype.scrollTo = vi.fn();

let host: HTMLDivElement;
afterEach(() => host?.remove());

async function render(chapterId: string | undefined, navigate = vi.fn(), path = "/app/guide") {
  host = document.createElement("div");
  document.body.append(host);
  await act(async () =>
    createRoot(host).render(
      <MemoryRouter initialEntries={[path]}>
        <KoalaGuidePage chapterId={chapterId} navigate={navigate} onOpenNavigation={vi.fn()} />
      </MemoryRouter>,
    ),
  );
  return { page: host, navigate };
}

it("lists the chapters for people and for agents, and opens one with a tap", async () => {
  const { page, navigate } = await render(undefined);
  const chapters = [...page.querySelectorAll('[data-testid="koala-guide-chapter"]')];
  expect(chapters).toHaveLength(14);
  expect(chapters[0]?.textContent).toContain("Primi passi");
  expect(page.textContent).toContain("For people");
  expect(page.textContent).toContain("For agents");
  // Projects were installed on 21/11/2026: the chapter is ready, with no «Coming soon».
  const projects = chapters.find((chapter) => chapter.textContent?.includes("Progetti"));
  expect(projects?.textContent).not.toContain("Coming soon");
  await act(async () => (chapters[2] as HTMLButtonElement).click());
  expect(navigate).toHaveBeenCalledWith("/app/guide/chat");
});

it("says so on a chapter that is still being built", async () => {
  // Today no chapter is «in-arrivo»: one is marked for this test alone, then put back.
  const chapter = KOALA_GUIDE_CHAPTERS.find((entry) => entry.id === "progetti") as {
    status: "pronto" | "in-arrivo";
  };
  const before = chapter.status;
  chapter.status = "in-arrivo";
  try {
    const { page } = await render(undefined);
    const chapters = [...page.querySelectorAll('[data-testid="koala-guide-chapter"]')];
    const projects = chapters.find((entry) => entry.textContent?.includes("Progetti"));
    expect(projects?.textContent).toContain("Coming soon");
  } finally {
    chapter.status = before;
  }
});

it("searches every chapter and links to the part where the words are", async () => {
  const { page, navigate } = await render(undefined);
  const input = page.querySelector('[data-testid="koala-guide-search"]') as HTMLInputElement;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    setter.call(input, "chat condivisa Jack");
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const hits = [...page.querySelectorAll('[data-testid="koala-guide-hit"]')];
  const chat = hits.find((hit) => hit.textContent?.startsWith("Chat · Chat condivisa"));
  expect(chat).toBeDefined();
  await act(async () => (chat as HTMLButtonElement).click());
  expect(navigate).toHaveBeenCalledWith("/app/guide/chat#chat-condivisa");
});

it("shows a chapter with an address for each part and the chapters it names", async () => {
  const { page, navigate } = await render("chat", vi.fn(), "/app/guide/chat");
  expect(page.querySelector("h1")?.textContent).toContain("Chat");
  expect(page.querySelector("#guida-chat-condivisa h2")?.textContent).toBe("Chat condivisa");
  expect(page.querySelector('[data-markdown=""]')?.textContent).toContain("Attività dell'agente");
  const related = [...page.querySelectorAll("section button")].map((button) => button.textContent);
  expect(related).toEqual(expect.arrayContaining(["Team", "Johnny e assistenza"]));
  const parts = [...page.querySelectorAll('nav[aria-label="Parts of the chapter"] a')];
  await act(async () => (parts[1] as HTMLAnchorElement).click());
  expect(navigate).toHaveBeenCalledWith("/app/guide/chat#chat-condivisa");
});

it("falls back to the list of chapters for a chapter that does not exist", async () => {
  const { page } = await render("manca", vi.fn(), "/app/guide/manca");
  expect(page.querySelector('[role="alert"]')?.textContent).toContain("not in the guide");
  expect(page.querySelectorAll('[data-testid="koala-guide-chapter"]')).toHaveLength(14);
});
