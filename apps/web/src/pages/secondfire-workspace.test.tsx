// @vitest-environment jsdom

import { navLinkPath } from "@secondfire/secondfire-guide/nav-links";
import { act } from "react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createQueryRoot } from "../lib/query/query-root.test-support";
import { NavLinkPage } from "./NavLinkPage";
import { PixelAccess } from "./settings/secondfire-access";

const space = "spazio-interno";
const practice = "123e4567-e89b-42d3-a456-426614174000";
let container: HTMLDivElement;
let root: ReturnType<typeof createQueryRoot>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createQueryRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

function open(id: string, responses: Record<string, unknown> = {}, query = "") {
  const calls = vi.fn(async (input: string | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" ? input : input.url, location.origin);
    if (url.pathname === "/rpc/me")
      return Response.json({
        json: { spaceId: "personal", navLinks: [{ id, label: "Pagina Koala" }] },
      });
    if (url.pathname === "/rpc/notifications/subscribe") {
      return new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true }),
      );
    }
    const path = url.pathname.replace("/api/secondfire/", "");
    const response = responses[`${init?.method ?? "GET"} ${path}`];
    if (response instanceof Response) return response;
    return Response.json(response ?? {});
  });
  vi.stubGlobal("fetch", calls);
  const path = navLinkPath(id, space) + query;
  return {
    calls,
    render: () =>
      act(async () =>
        root.render(
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path="/app/x/:linkId" element={<NavLinkPage />} />
            </Routes>
          </MemoryRouter>,
        ),
      ),
  };
}

const workspace = { access: { manage: false, member: false }, agents: [] };

it.each([
  "koala-aspetto",
  "koala-models",
  "koala-permissions",
  "koala-projects",
  "koala-chats",
  "koala-teams",
  "koala-memoria",
])("loads %s from the sidebar's space when the session defaults to Personal", async (id) => {
  const page = open(id, {
    "GET workspace": workspace,
    "GET models": { models: [] },
    "GET levels-and-approvals": { documents: [], deliveries: [], blocked: [] },
    "GET projects": { projects: [] },
    "GET teams": { teams: [] },
    "GET chats": { chats: [] },
    "GET memory": { entries: [], settings: {}, canManage: false },
  });
  await page.render();
  await vi.waitFor(() =>
    expect(page.calls).toHaveBeenCalledWith(
      id === "koala-memoria" ? "/api/secondfire/memory" : "/api/secondfire/workspace",
      expect.objectContaining({ headers: expect.objectContaining({ "x-rakazo-space-id": space }) }),
    ),
  );
});

it("keeps a reserved source refusal in its form and a message refusal in the message form", async () => {
  const refusal = "La chat del commercialista non accetta documenti riservati.";
  const messageRefusal = "Messaggio non disponibile.";
  const path = `chats/${practice}`;
  const page = open(
    "koala-chats",
    {
      "GET workspace": { ...workspace, access: { member: true, manage: false } },
      "GET chats": { chats: [{ id: practice, name: "Pratica Acero", practice: true }] },
      "GET projects": { projects: [] },
      "GET teams": { teams: [] },
      "GET sources": { sources: [] },
      [`GET ${path}`]: { agents: [], canAskPractice: false },
      [`GET ${path}/messages`]: { messages: [] },
      [`POST ${path}/messages`]: Response.json({ error: messageRefusal }, { status: 403 }),
      "POST sources": Response.json({ error: refusal }, { status: 403 }),
    },
    `&pratica=${practice}`,
  );
  await page.render();

  function form(label: string) {
    return [...container.querySelectorAll("form")].find(
      (item) => item.querySelector("button[type=submit]")?.textContent === label,
    );
  }
  async function submit(label: string) {
    const target = await vi.waitFor(() => {
      const current = form(label);
      expect(current).toBeDefined();
      return current!;
    });
    await act(async () => {
      target.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    return target;
  }

  const sources = await submit("Aggiungi fonte");
  await vi.waitFor(() =>
    expect(sources.querySelector('[role="alert"]')?.textContent).toBe(refusal),
  );
  const messages = await submit("Invia messaggio");
  await vi.waitFor(() =>
    expect(messages.querySelector('[role="alert"]')?.textContent).toBe(messageRefusal),
  );
  expect(sources.querySelector('[role="alert"]')?.textContent).toBe(refusal);
  expect(container.querySelectorAll('[role="alert"]')).toHaveLength(2);
});

it("shows Studio Acero erasure receipts to managers in Levels without raw IDs or personal data", async () => {
  const receiptId = "987e6543-e21b-42d3-a456-426614174999";
  const page = open("koala-permissions", {
    "GET workspace": { ...workspace, access: { member: true, manage: true } },
    "GET levels-and-approvals": {
      documents: [],
      deliveries: [],
      blocked: [],
      erasureReceipts: [
        {
          id: receiptId,
          deletedPersonal: 6,
          anonymizedShared: 8,
          createdAt: "2026-12-09T18:30:00.000Z",
          spaceName: "Ufficio",
        },
        {
          id: "987e6543-e21b-42d3-a456-426614174998",
          deletedPersonal: 2,
          anonymizedShared: 3,
          createdAt: "2026-12-09T19:00:00.000Z",
          spaceName: "spazio eliminato",
        },
      ],
    },
  });
  await page.render();

  await vi.waitFor(() => {
    expect(container.textContent).toContain("Ricevute di cancellazione (2)");
  });
  expect(container.textContent).toContain(
    "Ufficio · 6 dati personali rimossi · 8 contenuti condivisi anonimizzati",
  );
  expect(container.textContent).toContain(
    "spazio eliminato · 2 dati personali rimossi · 3 contenuti condivisi anonimizzati",
  );
  expect(container.textContent).not.toContain(receiptId);
});

it.each([
  ["models", "koala-models"],
  ["confirmations", "koala-permissions"],
])("opens %s from settings in the active space", async (section, id) => {
  const links = [{ id, label: "Panel", path: `/ext/${id}/`, trusted: false }];
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={["/app"]}>
        <Routes>
          <Route
            path="/app"
            element={
              <PixelAccess section={section} workspace={{ navLinks: links, spaceId: space }} />
            }
          />
          <Route path={navLinkPath(id, undefined)} element={<Destination />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  await act(async () => container.querySelector("button")!.click());
  expect(container.textContent).toBe(`?spazio=${space}`);
});

function Destination() {
  return <output>{useLocation().search}</output>;
}

it("moves a page from its old address to the new one, keeping the query and the anchor", async () => {
  const query = `?pratica=${practice}&spazio=${space}`;
  await act(async () =>
    root.render(
      <MemoryRouter initialEntries={[`/app/x/koala-chats${query}#invito`]}>
        <Routes>
          <Route path="/app/x/:linkId" element={<NavLinkPage />} />
          <Route path="/app/x/secondfire-chats" element={<Address />} />
        </Routes>
      </MemoryRouter>,
    ),
  );
  expect(container.textContent).toBe(`/app/x/secondfire-chats${query}#invito`);
});

function Address() {
  const { pathname, search, hash } = useLocation();
  return <output>{pathname + search + hash}</output>;
}
