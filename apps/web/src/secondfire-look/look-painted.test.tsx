// @vitest-environment jsdom
import { QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { PageContent } from "../lib/pages/pages";
import { usePageDocument } from "../lib/pages/pages";
import { queryClient } from "../lib/query/query";

it("paints a page a bot built again when the look changes around it", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => new EventTarget());
  vi.stubGlobal("fetch", async () => new Response("/*kit*/"));
  const app = document.documentElement;
  app.style.setProperty("--card", "#f2f2f2");
  const content: PageContent = {
    code: "export default () => null;",
    images: {},
    readImage: () => ({ queryKey: [], queryFn: () => Promise.reject(new Error("unread")) }),
  };
  let page: string | null = null;
  function Page() {
    page = usePageDocument(content).document;
    return null;
  }
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(
      <QueryClientProvider client={queryClient}>
        <Page />
      </QueryClientProvider>,
    ),
  );
  await vi.waitFor(() => expect(page).toContain("--background:#f2f2f2"));
  app.style.setProperty("--card", "#ffffff");
  await act(async () => {
    app.dataset.look = "new";
  });
  expect(page).toContain("--background:#ffffff");
  act(() => root.unmount());
});
