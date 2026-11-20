import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type {
  KoalaPracticeActivityDto,
  KoalaPracticeChatDto,
  KoalaPracticeDocumentDto,
  KoalaPracticeMessageDto,
  KoalaPracticeRequestDto,
} from "@rakazo/contracts";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createRoot } from "react-dom/client";
import { activateUiLocale } from "../../src/lib/locale/i18n";
import type { RpcClient } from "../../src/lib/query/rpc";
import { ConsultantPractices } from "../../src/pages/practice-chat/ConsultantPractices";
import { PracticeChat } from "../../src/pages/practice-chat/PracticeChat";
import "../../src/styles.css";

// Koala fork, chat di pratica (20/11/2026): the practice chat with invented data, for the
// captures at 393 and 1280 pixels, light and dark, of both sides. Drawn by the product's own
// components; the calls answer from memory, nothing leaves the page.
const params = new URLSearchParams(location.search);
const theme = params.get("theme") === "dark" ? "dark" : "light";
const screen = params.get("screen") ?? "company-chat";
document.documentElement.dataset.theme = theme;
document.documentElement.classList.toggle("dark", theme === "dark");
document.body.style.background = "var(--background)";
document.body.style.color = "var(--foreground)";
await activateUiLocale("it");

const consultantSide = screen.startsWith("consultant");
const at = (hours: number, minutes = 0) =>
  new Date(Date.UTC(2026, 10, 20, 8 + hours, minutes)).toISOString();
const agent = {
  name: "Lia",
  color: "#2F7D5B",
  koalaAppearance: { ears: "piegate", nose: "largo", fur: "chiaro" },
};
const chat: KoalaPracticeChatDto = {
  practiceId: "pratica-bilancio",
  spaceId: "azienda-officine",
  title: "Bilancio 2026",
  clientName: "Officine Inventate S.r.l.",
  status: "open",
  side: consultantSide ? "consultant" : "company",
  people: [
    { userId: "anna", name: "Anna Rossi", side: "company" },
    { userId: "marco", name: "Marco Bianchi", side: "consultant" },
  ],
  openRequests: 2,
  lastMessageAt: at(3, 40),
  canManage: !consultantSide,
  agent,
};
const message = (
  id: string,
  hours: number,
  side: "company" | "consultant",
  authorName: string,
  text: string,
  extra: Partial<KoalaPracticeMessageDto> = {},
): KoalaPracticeMessageDto => ({
  id,
  kind: "person",
  side,
  authorUserId: side === "company" ? "anna" : "marco",
  authorName,
  agentName: null,
  text,
  replyToId: null,
  citations: [],
  document: null,
  createdAt: at(hours, 5),
  mine: consultantSide ? side === "consultant" : side === "company",
  ...extra,
});
const messages: KoalaPracticeMessageDto[] = [
  message("m1", 0, "company", "Anna Rossi", "Buongiorno Marco, ecco la pratica del bilancio 2026."),
  message("m2", 1, "consultant", "Marco Bianchi", "Grazie Anna. Vi allego la bozza del bilancio.", {
    document: {
      sourceId: "fonte-bozza",
      versionId: "versione-bozza",
      fileName: "bozza-bilancio-2026.pdf",
      version: 1,
      level: "riservato",
    },
  }),
  message("m3", 2, "consultant", "Marco Bianchi", "Qual è il canone di locazione del capannone?"),
  message("m4", 2, "consultant", "Marco Bianchi", "Il canone inventato è 500 euro al mese.", {
    id: "m4",
    kind: "agent",
    agentName: "Lia",
    replyToId: "m3",
    citations: ["passaggio-1"],
    mine: false,
  }),
  message("m5", 3, "company", "Anna Rossi", "Confermo. Vi mando gli estratti conto entro venerdì."),
];
const requests: KoalaPracticeRequestDto[] = [
  {
    id: "r1",
    title: "Mandateci gli estratti conto di marzo",
    side: "consultant",
    status: "waiting",
    createdByName: "Marco Bianchi",
    createdAt: at(1, 10),
    updatedAt: at(3, 30),
    updatedByName: "Anna Rossi",
  },
  {
    id: "r2",
    title: "Firmare la bozza del bilancio",
    side: "company",
    status: "open",
    createdByName: "Anna Rossi",
    createdAt: at(3, 20),
    updatedAt: at(3, 20),
    updatedByName: null,
  },
  {
    id: "r3",
    title: "Visura camerale aggiornata",
    side: "consultant",
    status: "done",
    createdByName: "Marco Bianchi",
    createdAt: at(0, 30),
    updatedAt: at(1, 0),
    updatedByName: "Anna Rossi",
  },
];
const version = (
  id: string,
  fileName: string,
  by: string,
  origin: "person" | "external",
  level: "pubblico" | "privato" | "riservato",
) => ({
  level,
  id,
  version: 1,
  fileName,
  mimeType: "application/pdf",
  size: 48_000,
  documentDate: null,
  receivedAt: at(1, 5),
  broughtByName: by,
  channel: "upload" as const,
  origin,
  extraction: "done" as const,
  revokedAt: null,
  passageCount: 4,
});
const documents: KoalaPracticeDocumentDto[] = [
  {
    id: "fonte-bozza",
    practiceId: chat.practiceId,
    title: "bozza-bilancio-2026.pdf",
    createdAt: at(1, 5),
    revokedAt: null,
    versions: [
      version(
        "versione-bozza",
        "bozza-bilancio-2026.pdf",
        "Marco Bianchi",
        "external",
        "riservato",
      ),
    ],
  },
  {
    id: "fonte-contratto",
    practiceId: chat.practiceId,
    title: "contratto-locazione.pdf",
    createdAt: at(0, 5),
    revokedAt: null,
    versions: [
      version("versione-contratto", "contratto-locazione.pdf", "Anna Rossi", "person", "privato"),
    ],
  },
];
const activity: KoalaPracticeActivityDto[] = [
  {
    id: "a1",
    kind: "request.waiting",
    at: at(3, 30),
    who: "Anna Rossi",
    label: requests[0]!.title,
    side: "company",
  },
  {
    id: "a2",
    kind: "request.opened",
    at: at(3, 20),
    who: "Anna Rossi",
    label: requests[1]!.title,
    side: "company",
  },
  {
    id: "a3",
    kind: "agent.answered",
    at: at(2, 5),
    who: "Lia",
    label: "Marco Bianchi",
    side: "consultant",
  },
  {
    id: "a4",
    kind: "document",
    at: at(1, 5),
    who: "Marco Bianchi",
    label: "bozza-bilancio-2026.pdf",
    side: "consultant",
  },
  {
    id: "a5",
    kind: "person.joined",
    at: at(0, 1),
    who: null,
    label: "Marco Bianchi",
    side: "consultant",
  },
];
const noModel = screen === "consultant-no-model";
const fake = {
  practiceChat: {
    list: async () => ({
      side: "consultant",
      companies: [
        {
          spaceId: "azienda-officine",
          name: "Officine Inventate S.r.l.",
          chats: [
            chat,
            {
              ...chat,
              practiceId: "pratica-iva",
              title: "Dichiarazione IVA 2026",
              openRequests: 0,
              lastMessageAt: at(-20),
            },
          ],
        },
        {
          spaceId: "azienda-panificio",
          name: "Panificio Immaginario",
          chats: [
            {
              ...chat,
              spaceId: "azienda-panificio",
              practiceId: "pratica-panificio",
              title: "Contabilità 2026",
              clientName: "Panificio Immaginario",
              openRequests: 1,
            },
          ],
        },
      ],
    }),
    messages: async () => ({ chat, messages: noModel ? messages.slice(0, 3) : messages }),
    requests: async () => ({ requests }),
    documents: async () => ({ documents }),
    activity: async () => ({ activity }),
    invites: async () => ({
      invites: [
        {
          id: "i1",
          email: "studio.verdi@example.test",
          createdAt: at(2),
          expiresAt: at(200),
          invitedByName: "Anna Rossi",
        },
      ],
    }),
    agentChoices: async () => ({
      agents: [
        { botId: "lia", name: "Lia" },
        { botId: "tobia", name: "Tobia" },
      ],
    }),
    model: async () => ({
      side: "consultant",
      model: null,
      choices: [{ provider: "openai", models: ["gpt-inventato-1", "gpt-inventato-2"] }],
      subscriptions: [
        { provider: "anthropic", label: "Claude", models: ["claude-inventato"] },
        { provider: "openai-codex", label: "ChatGPT", models: ["gpt-abbonamento-inventato"] },
        { provider: "xai", label: "Grok", models: ["grok-inventato"] },
      ],
    }),
    send: async () => ({
      message: messages[2],
      reply: null,
      agent: noModel
        ? {
            status: "no_model",
            detail:
              "Per far rispondere l'agente serve un modello collegato al tuo account. Collegalo dalla chat: «Collega il tuo modello». L'azienda non paga le tue domande.",
          }
        : null,
    }),
    setRequest: async () => ({ request: requests[0] }),
    openRequest: async () => ({ request: requests[1] }),
  },
  practices: { removePerson: async () => ({}) },
} as unknown as RpcClient;

function Screen() {
  if (screen === "consultant-list") return <ConsultantPractices userId="marco" client={fake} />;
  return (
    <div className="flex h-dvh flex-col">
      <PracticeChat
        rpc={fake}
        target={{ spaceId: consultantSide ? chat.spaceId : undefined, practiceId: chat.practiceId }}
        onBack={() => undefined}
      />
    </div>
  );
}

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchInterval: false } },
});
createRoot(document.getElementById("root")!).render(
  <I18nProvider i18n={i18n}>
    <QueryClientProvider client={client}>
      <div data-testid="koala-practice-chat">
        <Screen />
      </div>
    </QueryClientProvider>
  </I18nProvider>,
);
