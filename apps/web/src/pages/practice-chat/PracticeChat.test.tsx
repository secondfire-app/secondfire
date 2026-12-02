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
  OptionSelect: ({
    value,
    options,
    onValueChange,
  }: {
    value: string;
    options: Array<{ value: string; label: string }>;
    onValueChange: (value: string) => void;
  }) => (
    <select
      data-testid="koala-level-select"
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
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
        subscriptions: [{ provider: "anthropic", label: "Claude", models: ["claude-inventato"] }],
      })),
      send: vi.fn(async () => ({
        message,
        reply: null,
        agent: {
          status: "no_model",
          detail: "La domanda si è fermata senza addebiti. Il titolare riceve un avviso.",
        },
      })),
      setRequest: vi.fn(async () => ({})),
      upload: vi.fn(async () => ({ message })),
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

it("shows the accountant that the question stopped without charges and the owner is notified", async () => {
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
  expect(document.body.textContent).toContain(
    "La domanda si è fermata senza addebiti. Il titolare riceve un avviso.",
  );
  expect(rpc.practiceChat.model).not.toHaveBeenCalled();
  expect(document.querySelector("form[aria-label='Connect your model']")).toBeNull();
  expect(button("Sign in with Claude")).toBeUndefined();
  await act(async () => root.unmount());
});

// Company funding supersedes the personal model UI of November 20, including saved selections.
it("reports a revoked company model without offering an old personal connection", async () => {
  const rpc = fakeRpc(chat("consultant", false));
  const detail = "Il modello aziendale è stato revocato. Il titolare riceve un avviso.";
  rpc.practiceChat.send.mockResolvedValue({
    message,
    reply: null,
    agent: { status: "no_model", detail },
  });
  rpc.practiceChat.model.mockResolvedValue({
    side: "consultant",
    model: { provider: "openai", modelId: "modello-ritirato", label: "Chiave", available: false },
    choices: [{ provider: "openai", models: ["modello-inventato"] }],
    subscriptions: [{ provider: "anthropic", label: "Claude", models: ["claude-inventato"] }],
  } as never);
  const root = await render(rpc, "azienda-1");
  const box = document.querySelector("textarea")!;
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    setter.call(box, "Qual è il canone?");
    box.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => document.querySelector<HTMLInputElement>("input[type=checkbox]")!.click());
  await act(async () => button("Send")!.click());
  for (let tick = 0; tick < 4; tick++)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(document.body.textContent).toContain(detail);
  expect(document.body.textContent).not.toContain("modello-ritirato");
  expect(rpc.practiceChat.model).not.toHaveBeenCalled();
  expect(document.querySelector("form[aria-label='Connect your model']")).toBeNull();
  expect(button("Sign in with Claude")).toBeUndefined();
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
  expect(document.body.textContent).toContain(
    "The client company pays with the model it selected for practices.",
  );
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

it("uploads a document with the level its uploader chose", async () => {
  const rpc = fakeRpc(chat("consultant", false));
  const root = await render(rpc, "azienda-1");
  const level = document.querySelector<HTMLSelectElement>("[data-testid=koala-level-select]")!;
  expect(level.value).toBe("privato");
  await act(async () => {
    level.value = "riservato";
    level.dispatchEvent(new Event("change", { bubbles: true }));
  });
  const input = document.querySelector<HTMLInputElement>("input[type=file]")!;
  const file = new File(["documento inventato"], "parere.txt", { type: "text/plain" });
  await act(async () => {
    Object.defineProperty(input, "files", { value: [file], configurable: true });
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  for (let tick = 0; tick < 6; tick++)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
  expect(rpc.practiceChat.upload).toHaveBeenCalledWith(
    expect.objectContaining({
      spaceId: "azienda-1",
      practiceId: "pratica-1",
      fileName: "parere.txt",
      level: "riservato",
    }),
  );
  await act(async () => root.unmount());
});
