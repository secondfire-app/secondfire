// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { CommentsPanel, DocumentList } from "./ConsultantViews";

vi.mock("@lingui/react/macro", async (original) => {
  const { useLingui } = await original<typeof import("@lingui/react/macro")>();
  return { useLingui, Trans: ({ children }: { children: import("react").ReactNode }) => children };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@rakazo/ui-web", () => ({
  BotAvatar: () => <span data-avatar="koala" />,
  LogoAvatar: () => <span data-logo />,
}));
afterEach(() => document.body.replaceChildren());
it("places the consultant choice below the heading and names the selected reply recipient", async () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(
      <CommentsPanel
        company
        replyTo="Paolo Conti"
        choice={<fieldset data-choice />}
        onSend={async () => undefined}
        onRemove={async () => undefined}
      />,
    ),
  );
  expect(document.querySelector("h2")?.nextElementSibling?.hasAttribute("data-choice")).toBe(true);
  expect(document.querySelector("textarea")?.placeholder).toBe("Reply to Paolo Conti");
  await act(async () => root.unmount());
});
it("shows comments as plain text and cannot invoke an agent", async () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const send = vi.fn(async () => undefined);
  await act(async () =>
    root.render(
      <CommentsPanel
        data={{
          through: "2026-11-15T12:00:00Z",
          version: 1,
          comments: [
            {
              id: "comment",
              text: "<img src=x onerror=alert(1)>",
              name: "Giulia",
              affiliation: "Studio inventato",
              createdAt: "2026-11-15T11:00:00Z",
              mine: false,
              unread: true,
            },
          ],
        }}
        onSend={send}
        onRemove={async () => undefined}
      />,
    ),
  );
  expect(document.body.textContent).toContain("<img src=x onerror=alert(1)>");
  expect(document.querySelector("img")).toBeNull();
  expect(document.querySelector("textarea")?.maxLength).toBe(4000);
  expect((document.querySelector('button[type="submit"]') as HTMLButtonElement).disabled).toBe(
    true,
  );
  expect(document.body.textContent).not.toMatch(/Avvia|Agente|Modifica/);
  await act(async () => root.unmount());
});
it("prioritizes unread comments over document changes and opens the selected document", async () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const open = vi.fn();
  await act(async () =>
    root.render(
      <DocumentList
        rows={[
          {
            pageId: "page",
            title: "Bilancio inventato",
            author: { name: "Marta", color: null, koalaAppearance: null },
            sharedBy: "Marta",
            updatedAt: "2026-11-15T11:00:00Z",
            occurredAt: "2026-11-15T11:00:00Z",
            newComments: 2,
            changed: true,
          },
        ]}
        onOpen={open}
      />,
    ),
  );
  expect(document.body.textContent).toContain("2 new comments");
  expect(document.body.textContent).not.toContain("Changed since your last visit");
  await act(async () => (document.querySelector("button") as HTMLButtonElement).click());
  expect(open).toHaveBeenCalledWith(expect.objectContaining({ pageId: "page" }));
  await act(async () => root.unmount());
});

it("places new before the first unread comment by someone else, never before a personal comment", async () => {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const comment = {
    name: "Marta",
    affiliation: "Company",
    createdAt: "2026-11-15T11:00:00Z",
    unread: true,
  };
  await act(async () =>
    root.render(
      <CommentsPanel
        data={{
          through: "2026-11-15T12:00:00Z",
          version: 1,
          comments: [
            { ...comment, id: "mine", text: "My earlier reply", mine: true },
            { ...comment, id: "read", text: "Read question", mine: false, unread: false },
            { ...comment, id: "new", text: "New question", mine: false },
          ],
        }}
        onSend={async () => undefined}
        onRemove={async () => undefined}
      />,
    ),
  );
  const divider = document.querySelector(".consultant-new-divider")!;
  expect(divider.previousElementSibling?.textContent).toContain("Read question");
  expect(divider.nextElementSibling?.textContent).toContain("New question");
  await act(async () => root.unmount());
});
