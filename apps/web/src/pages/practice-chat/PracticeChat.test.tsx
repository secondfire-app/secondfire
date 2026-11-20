// @vitest-environment jsdom
import type { KoalaPracticeChatDto, KoalaPracticeMessageDto } from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import type { RpcClient } from "../../lib/query/rpc";

vi.mock("@lingui/react/macro", async (original) => {
  const { useLingui } = await original<typeof import("@lingui/react/macro")>();
  return { useLingui, Trans: ({ children }: { children: import("react").ReactNode }) => children };
});
vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
vi.mock("@rakazo/ui-web", () => ({
  Button: (props: import("react").ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
  BotAvatar: ({ identity }: { identity: string }) => <span data-testid="koala">{identity}</span>,
  LogoAvatar: () => <span />,
  toast: { success: vi.fn(), error: vi.fn() },
}));

const { PracticeChat } = await import("./PracticeChat");

const chat = (side: "company" | "consultant", canManage: boolean): KoalaPracticeChatDto => ({
  practiceId: "pratica-1",
  spaceId: "azienda-1",
  title: "Bilancio inventato",
  clientName: "Cliente inventato",
  status: "open",
  side,
  people: [
    { userId: "anna", name: "Anna Inventata", side: "company" },
    { userId: "marco", name: "Marco Inventato", side: "consultant" },
  ],
  openRequests: 1,
  lastMessageAt: null,
  canManage,
  agent: { name: "Lia", color: "#2F7D5B", koalaAppearance: null },
});
const message: KoalaPracticeMessageDto = {
  id: "m1",
  kind: "agent",
  side: "consultant",
  authorUserId: "marco",
  authorName: "Marco Inventato",
  agentName: "Lia",
  text: "Il canone inventato è 500 euro.",
  replyToId: "m0",
  citations: ["p1"],
  document: null,
  createdAt: "2026-11-20T09:00:00.000Z",
  mine: false,
};

function fakeRpc(view: KoalaPracticeChatDto) {
  return {
    practiceChat: {
      messages: vi.fn(async () => ({ chat: view, messages: [message] })),
      requests: vi.fn(async () => ({
        requests: [
          {
            id: "r1",
            title: "Estratti conto inventati",
            side: "consultant",
            status: "open",
            createdByName: "Marco Inventato",
            createdAt: "2026-11-20T08:00:00.000Z",
            updatedAt: "2026-11-20T08:00:00.000Z",
            updatedByName: null,
          },
        ],
      })),
      documents: vi.fn(async () => ({ documents: [] })),
      activity: vi.fn(async () => ({ activity: [] })),
      invites: vi.fn(async () => ({ invites: [] })),
      agentChoices: vi.fn(async () => ({ agents: [] })),
      model: vi.fn(async () => ({
        side: "consultant",
        model: null,
        choices: [{ provider: "openai", models: ["modello-inventato"] }],
      })),
      send: vi.fn(async () => ({
        message,
        reply: null,
        agent: { status: "no_model", detail: "Serve un modello collegato al tuo account." },
      })),
      setRequest: vi.fn(async () => ({})),
    },
  };
}

async function render(rpc: ReturnType<typeof fakeRpc>, spaceId?: string) {
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () =>
    root.render(
      <QueryClientProvider client={client}>
        <PracticeChat
          rpc={rpc as unknown as RpcClient}
          target={{ spaceId, practiceId: "pratica-1" }}
          onBack={() => undefined}
        />
      </QueryClientProvider>,
    ),
  );
  for (let tick = 0; tick < 4; tick++)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  return root;
}
const button = (label: string) =>
  [...document.querySelectorAll("button")].find((b) => b.textContent?.trim() === label);

afterEach(() => {
  document.body.replaceChildren();
  vi.clearAllMocks();
});

it("shows the accountant the chat of the named company, the agent's answer and no management", async () => {
  const rpc = fakeRpc(chat("consultant", false));
  const root = await render(rpc, "azienda-1");
  expect(rpc.practiceChat.messages).toHaveBeenCalledWith({
    spaceId: "azienda-1",
    practiceId: "pratica-1",
  });
  expect(document.body.textContent).toContain("Bilancio inventato");
  expect(document.body.textContent).toContain("Il canone inventato è 500 euro.");
  expect(document.body.textContent).toContain("Based on 1 passage of the practice");
  expect(document.querySelectorAll("[data-testid=koala]").length).toBeGreaterThan(0);
  expect(document.body.textContent).not.toContain("Invite the accountant");
  expect(rpc.practiceChat.invites).not.toHaveBeenCalled();
  await act(async () => root.unmount());
});

it("tells the accountant without a model how to connect one", async () => {
  const rpc = fakeRpc(chat("consultant", false));
  const root = await render(rpc, "azienda-1");
  const box = document.querySelector("textarea")!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    setter.call(box, "Qual è il canone?");
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  const ask = document.querySelector<HTMLInputElement>("input[type=checkbox]")!;
  await act(async () => ask.click());
  await act(async () => button("Send")!.click());
  for (let tick = 0; tick < 4; tick++)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(rpc.practiceChat.send).toHaveBeenCalledWith({
    spaceId: "azienda-1",
    practiceId: "pratica-1",
    text: "Qual è il canone?",
    askAgent: true,
  });
  expect(document.body.textContent).toContain("Serve un modello collegato al tuo account.");
  expect(document.querySelector("form[aria-label='Connect your model']")).not.toBeNull();
  await act(async () => root.unmount());
});

it("lets the company manager invite the accountant and move a request", async () => {
  const rpc = fakeRpc(chat("company", true));
  const root = await render(rpc);
  expect(rpc.practiceChat.messages).toHaveBeenCalledWith({
    spaceId: undefined,
    practiceId: "pratica-1",
  });
  expect(document.body.textContent).toContain("Invite the accountant");
  expect(document.body.textContent).toContain("Remove access");
  const done = [...document.querySelectorAll("fieldset button")].find(
    (b) => b.textContent === "Done",
  ) as HTMLButtonElement;
  await act(async () => done.click());
  expect(rpc.practiceChat.setRequest).toHaveBeenCalledWith({
    spaceId: undefined,
    practiceId: "pratica-1",
    requestId: "r1",
    status: "done",
  });
  await act(async () => root.unmount());
});
