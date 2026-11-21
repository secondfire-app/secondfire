// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { KoalaNews } from "./KoalaNews";
import {
  KoalaNewsActivityRow,
  KoalaNewsMenuItems,
  KoalaNewsTodayCard,
} from "./koala-news-entry-points";

// Koala fork, bacheca «Novità» (21/11/2026).
vi.mock("@lingui/react/macro", async (original) => {
  const { useLingui } = await original<typeof import("@lingui/react/macro")>();
  return { useLingui, Trans: ({ children }: { children: ReactNode }) => children };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@rakazo/ui-web", () => ({
  Button: (props: import("react").ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
  toast: { success: vi.fn(), error: vi.fn() },
}));
vi.mock("@rakazo/chat-ui/web", () => ({
  ChatMarkdown: ({ children }: { children: string }) => <div data-markdown="">{children}</div>,
}));

const today = new Date().toISOString();
const entry = (id: string, read = false) => ({
  id,
  key: `prova:${id}`,
  publishedAt: today,
  title: `Titolo ${id}`,
  summary: `Riga ${id}`,
  text: `Testo intero ${id}`,
  howTo: `Esempio ${id}`,
  images: id === "n-1" ? [{ src: "/koala-novita/n-1.png", alt: "Schermata di n-1" }] : [],
  read,
});
const board = vi.hoisted(() => ({ entries: [] as unknown[], unread: 0, card: [] as unknown[] }));
const markRead = vi.hoisted(() => vi.fn());
const option = (key: string, data: () => unknown) => ({
  queryKey: ["koalaNews", key],
  queryFn: async () => data(),
});
vi.mock("../../lib/query/query", () => ({
  useSpaceQueries: () => ({
    koalaNews: {
      key: () => ["koalaNews"],
      list: { queryOptions: () => option("list", () => board) },
      unread: { queryOptions: () => option("unread", () => ({ unread: board.unread })) },
      get: {
        queryOptions: ({ input }: { input: { id: string } }) =>
          option(`get-${input.id}`, () =>
            (board.entries as Array<{ id: string }>).find((row) => row.id === input.id),
          ),
      },
      card: { queryOptions: () => option("card", () => ({ entries: board.card })) },
    },
  }),
}));
vi.mock("../../lib/query/space-rpc", () => ({
  useSpaceRpc: () => ({ koalaNews: { markRead } }),
}));

let host: HTMLDivElement;
const roots: Array<import("react-dom/client").Root> = [];
beforeEach(() => {
  markRead.mockReset().mockResolvedValue({ unread: 0 });
  board.entries = [entry("n-1"), entry("n-2", true)];
  board.unread = 1;
  board.card = [];
});
afterEach(async () => {
  // Unmounted, so nothing of one test answers in the next.
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  host?.remove();
});

async function render(node: ReactNode, path = "/app") {
  host = document.createElement("div");
  document.body.append(host);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRoot(host);
  roots.push(root);
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>{node}</MemoryRouter>
      </QueryClientProvider>,
    ),
  );
  await act(async () => {
    await client.refetchQueries();
  });
  // The query cache tells the components on a timer: let it run inside act.
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  return host;
}

it("lists the board newest first, with a dot on what is not read", async () => {
  const navigate = vi.fn();
  const page = await render(
    <KoalaNews navigate={navigate} setMobileSidebarOpen={vi.fn()} />,
    "/app/news",
  );
  const rows = [...page.querySelectorAll('[data-testid="koala-news-entry"]')];
  expect(rows.map((row) => row.getAttribute("data-read"))).toEqual(["false", "true"]);
  expect(rows[0]?.querySelector("[data-koala-news-unread]")).not.toBeNull();
  expect(rows[1]?.querySelector("[data-koala-news-unread]")).toBeNull();
  expect(rows[0]?.textContent).toContain("Titolo n-1");
  expect(rows[0]?.textContent).toContain("Riga n-1");
  await act(async () => (rows[0] as HTMLButtonElement).click());
  expect(navigate).toHaveBeenCalledWith("/app/news/n-1");
  // «Segna tutte come lette».
  const all = page.querySelector('[data-testid="koala-news-mark-all"]') as HTMLButtonElement;
  await act(async () => all.click());
  expect(markRead).toHaveBeenCalledWith({});
});

it("opens one entry in full, with «Come si usa» and its image, and marks it as read once", async () => {
  const page = await render(
    <KoalaNews navigate={vi.fn()} setMobileSidebarOpen={vi.fn()} />,
    "/app/news/n-1",
  );
  const article = page.querySelector('[data-testid="koala-news-article"]');
  expect(article?.querySelector("h1")?.textContent).toBe("Titolo n-1");
  expect(article?.textContent).toContain("Testo intero n-1");
  expect(article?.textContent).toContain("How to use it");
  expect(article?.textContent).toContain("Esempio n-1");
  expect(article?.querySelector("img")?.getAttribute("src")).toBe("/koala-novita/n-1.png");
  expect(article?.querySelector("img")?.getAttribute("alt")).toBe("Schermata di n-1");
  expect(markRead).toHaveBeenCalledTimes(1);
  expect(markRead).toHaveBeenCalledWith({ ids: ["n-1"] });
});

it("does not mark again an entry already read", async () => {
  await render(<KoalaNews navigate={vi.fn()} setMobileSidebarOpen={vi.fn()} />, "/app/news/n-2");
  expect(markRead).not.toHaveBeenCalled();
});

it("puts «Novità» with the unread count and «Guida» in the account menu", async () => {
  const news = vi.fn();
  const guide = vi.fn();
  board.unread = 3;
  const menu = await render(<KoalaNewsMenuItems onOpenNews={news} onOpenGuide={guide} />);
  const item = menu.querySelector('[data-testid="koala-news-menu-item"]') as HTMLButtonElement;
  expect(item.getAttribute("aria-label")).toBe("News, 3 not read");
  expect(item.textContent).toContain("3");
  await act(async () => item.click());
  await act(async () =>
    (menu.querySelector('[data-testid="koala-guide-menu-item"]') as HTMLButtonElement).click(),
  );
  expect([news.mock.calls.length, guide.mock.calls.length]).toEqual([1, 1]);
});

it("shows «Novità di Koala» at the top of the bell's list", async () => {
  const open = vi.fn();
  board.unread = 2;
  const row = await render(<KoalaNewsActivityRow onOpen={open} />);
  const button = row.querySelector('[data-testid="koala-news-activity-row"]') as HTMLButtonElement;
  expect(button.getAttribute("aria-label")).toBe("Koala news, 2 not read");
  await act(async () => button.click());
  expect(open).toHaveBeenCalled();
});

it("shows «Novità di oggi» once, opens an entry with a tap and closes with the cross", async () => {
  board.card = ["c-1", "c-2", "c-3", "c-4", "c-5"].map((id) => entry(id));
  const navigate = vi.fn();
  const card = await render(<KoalaNewsTodayCard navigate={navigate} />);
  const section = card.querySelector('[data-testid="koala-news-today"]');
  expect(section?.getAttribute("aria-label")).toBe("Today's news");
  expect(section?.querySelectorAll("li")).toHaveLength(3);
  expect(section?.textContent).toContain("And 2 more on the board");
  await act(async () => (section!.querySelector("li button") as HTMLButtonElement).click());
  expect(navigate).toHaveBeenCalledWith("/app/news/c-1");
  expect(card.querySelector('[data-testid="koala-news-today"]')).toBeNull();
});

it("closes «Novità di oggi» with the cross and shows nothing when there is nothing new", async () => {
  board.card = [entry("c-1")];
  const card = await render(<KoalaNewsTodayCard navigate={vi.fn()} />);
  await act(async () => (card.querySelector('[aria-label="Close"]') as HTMLButtonElement).click());
  expect(card.querySelector('[data-testid="koala-news-today"]')).toBeNull();
  board.card = [];
  const empty = await render(<KoalaNewsTodayCard navigate={vi.fn()} />);
  expect(empty.querySelector('[data-testid="koala-news-today"]')).toBeNull();
});
