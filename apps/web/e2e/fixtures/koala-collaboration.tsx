import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type {
  KoalaAgentDto,
  KoalaLessonDto,
  KoalaOutcomeDto,
  KoalaPendingRequestDto,
  KoalaProcedureVersionDto,
  KoalaWorkEventDto,
} from "@rakazo/contracts";
import { KOALA_EARS, KOALA_NOSES } from "@rakazo/contracts";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { activateUiLocale } from "../../src/lib/locale/i18n";
import type { KoalaCollaborationTab } from "../../src/pages/collaboration/koala-collaboration-views";
import {
  KoalaCollaborationTabs,
  KoalaLessonsView,
  KoalaOutcomesView,
  KoalaPendingRequestsView,
  KoalaProcedureProposalsView,
  KoalaWorkEventsView,
} from "../../src/pages/collaboration/koala-collaboration-views";
import "../../src/styles.css";

// Koala fork, memoria fase 5: the «Approvazioni» screens with invented data, for the captures at
// 393 and 1280 pixels, light and dark. Drawn by the product's own components.
const params = new URLSearchParams(location.search);
const theme = params.get("theme") === "dark" ? "dark" : "light";
const screen = (params.get("screen") ?? "requests") as KoalaCollaborationTab;
document.documentElement.dataset.theme = theme;
document.documentElement.classList.toggle("dark", theme === "dark");
document.body.style.background = "var(--background)";
document.body.style.color = "var(--foreground)";
await activateUiLocale("it");

const agent = (id: string, name: string, color: string, index: number): KoalaAgentDto => ({
  id,
  name,
  color,
  koalaAppearance: {
    ears: KOALA_EARS[index % KOALA_EARS.length],
    nose: KOALA_NOSES[index % KOALA_NOSES.length],
    fur: index % 2 ? "medio" : "chiaro",
  },
});
const lia = agent("agente-lia", "Lia", "#2F7D5B", 0);
const tobia = agent("agente-tobia", "Tobia", "#7C3AED", 1);
const at = (hours: number) => new Date(Date.UTC(2026, 10, 19, 9 + hours, 12)).toISOString();

const requests: KoalaPendingRequestDto[] = [
  {
    id: "kp_3f2a9c1e7b5d4a8f9e0c1b2a3d4e5f60",
    runId: "run-1",
    threadId: "thread-1",
    kind: "gmail_send_email",
    code: "4KX9P2",
    title: "Inviare al cliente il parere firmato, con l'allegato «parere-officine.pdf»?",
    agent: lia,
    createdAt: at(0),
    expiresAt: null,
  },
  {
    id: "kp_9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e",
    runId: "run-2",
    threadId: "thread-2",
    kind: "skill_update",
    code: "7HQ3MZ",
    title: "Aggiornare la procedura «solleciti»?",
    agent: tobia,
    createdAt: at(1),
    expiresAt: at(1.5),
  },
];
const version = (overrides: Partial<KoalaProcedureVersionDto>): KoalaProcedureVersionDto => ({
  id: "v",
  skillId: "solleciti",
  lineageId: "solleciti",
  version: 1,
  name: "solleciti",
  description: "Solleciti di pagamento",
  content: "",
  change: "update",
  status: "active",
  origin: "person",
  byName: "Marta Bianchi",
  approverName: null,
  approvalChannel: null,
  approvedAtInstallation: false,
  decidedAt: null,
  createdAt: at(-48),
  ...overrides,
});
const v1 = version({
  id: "v1",
  approvedAtInstallation: true,
  status: "superseded",
  content:
    "---\nname: solleciti\n---\nControlla le fatture scadute da 30 giorni.\nScrivi un sollecito cortese.\nMandalo al cliente.",
});
const v2 = version({
  id: "v2",
  version: 2,
  approverName: "Marta Bianchi",
  approvalChannel: "app",
  decidedAt: at(-24),
  content:
    "---\nname: solleciti\n---\nControlla le fatture scadute da 30 giorni.\nScrivi un sollecito cortese.\nChiedi conferma prima di mandarlo.",
});
const v3 = version({
  id: "v3",
  version: 3,
  status: "proposed",
  origin: "agent",
  byName: null,
  createdAt: at(1),
  content:
    "---\nname: solleciti\n---\nControlla le fatture scadute da 15 giorni.\nScrivi un sollecito cortese, con l'importo e la data.\nChiedi conferma prima di mandarlo.",
});
const newProcedure = version({
  id: "n1",
  skillId: null,
  lineageId: "n1",
  name: "note-riunione",
  change: "create",
  status: "proposed",
  byName: "Paolo Verdi",
  content:
    "---\nname: note-riunione\n---\nDopo ogni riunione scrivi tre righe: decisioni, chi fa cosa, scadenze.",
});
const lessons: KoalaLessonDto[] = [
  {
    id: "l1",
    practiceId: null,
    content:
      "Quando la domanda chiede il valore di oggi, rispondi con il fatto in vigore e cita la sua fonte.",
    origin: "person",
    scope: "common",
    status: "proposed",
    privacy: "clean",
    privacyReasons: [],
    examPassed: false,
    examReason: "Esame non disponibile: senza domande tenute da parte la lezione resta proposta.",
    fromCheck: true,
    createdAt: at(-2),
  },
  {
    id: "l2",
    practiceId: null,
    content: "Per Officine Inventate il preavviso si conta dalla lettera del fornitore.",
    origin: "person",
    scope: "common",
    status: "proposed",
    privacy: "client_data",
    privacyReasons: ["nome-cliente", "titolo-fonte"],
    examPassed: null,
    examReason: null,
    fromCheck: false,
    createdAt: at(-1),
  },
  {
    id: "l3",
    practiceId: "p1",
    content: "In questa pratica le scadenze si contano in giorni lavorativi.",
    origin: "person",
    scope: "practice",
    status: "active",
    privacy: "clean",
    privacyReasons: [],
    examPassed: null,
    examReason: null,
    fromCheck: false,
    createdAt: at(-30),
  },
];
const outcomes: KoalaOutcomeDto[] = [
  {
    id: "o1",
    practiceId: "p1",
    practiceTitle: "Contratto di manutenzione",
    kind: "client_document",
    documentName: "parere-officine.pdf",
    status: "proposed",
    agent: lia,
    createdAt: at(0),
    decidedAt: null,
    deliveredAt: null,
  },
  {
    id: "o2",
    practiceId: "p1",
    practiceTitle: "Contratto di manutenzione",
    kind: "practice_email",
    documentName: null,
    status: "delivered",
    agent: lia,
    createdAt: at(-5),
    decidedAt: at(-5),
    deliveredAt: at(-4.9),
  },
];
const event = (
  id: string,
  hours: number,
  name: string,
  extra: Partial<KoalaWorkEventDto> = {},
): KoalaWorkEventDto => ({
  id,
  at: at(hours),
  category: "approval",
  event: name,
  subjectKind: "action",
  subjectId: id,
  actorName: null,
  actorKind: "system",
  channel: null,
  detail: null,
  metrics: {},
  ...extra,
});
const events: KoalaWorkEventDto[] = [
  event("e6", 1.2, "approval.approved", {
    actorName: "Marta Bianchi",
    actorKind: "person",
    channel: "whatsapp",
  }),
  event("e5", 1.1, "approval.requested", { detail: "gmail_send_email" }),
  event("e4", 1, "job.waiting_input", {
    category: "job",
    subjectKind: "run",
    actorKind: "agent",
    detail: "user_message",
  }),
  event("e3", 0.5, "loop.budget", {
    category: "loop",
    subjectKind: "loop",
    detail: "giri",
    metrics: { rounds: 250 },
  }),
  event("e2", -4.9, "email.delivered", { category: "outcome", subjectKind: "practice_email" }),
  event("e1", -48, "approval.installation", {
    subjectKind: "procedure",
    detail: "migration-29990122050000",
  }),
];

function Screen() {
  const [tab, setTab] = useState<KoalaCollaborationTab>(screen);
  const [history, setHistory] = useState<Record<string, KoalaProcedureVersionDto[] | undefined>>({
    solleciti: [v3, v2, v1],
  });
  const noop = () => {};
  return (
    <main
      className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6"
      data-testid="koala-collaboration"
    >
      <header className="flex flex-col gap-1">
        <h1 className="font-medium text-foreground text-heading3">Approvazioni</h1>
        <p className="text-muted-foreground text-body-sm">
          Ciò che aspetta una persona: richieste degli agenti, modifiche alle procedure, lezioni ed
          esiti per i clienti. Ogni decisione tiene il tuo nome, l'ora e da dove hai risposto.
        </p>
      </header>
      <KoalaCollaborationTabs
        tab={tab}
        onTab={setTab}
        showEvents
        counts={{ requests: 2, procedures: 2, lessons: 2, outcomes: 1 }}
      />
      {tab === "requests" ? <KoalaPendingRequestsView requests={requests} onAnswer={noop} /> : null}
      {tab === "procedures" ? (
        <KoalaProcedureProposalsView
          proposals={[
            { proposal: v3, active: v2, canDecide: true },
            { proposal: newProcedure, active: null, canDecide: false },
          ]}
          history={history}
          onDecide={noop}
          onHistory={(id) =>
            setHistory({ ...history, [id]: history[id] ? undefined : [v3, v2, v1] })
          }
          onRestore={noop}
        />
      ) : null}
      {tab === "lessons" ? (
        <KoalaLessonsView lessons={lessons} onConfirm={noop} onReject={noop} />
      ) : null}
      {tab === "outcomes" ? <KoalaOutcomesView outcomes={outcomes} onDecide={noop} /> : null}
      {tab === "events" ? <KoalaWorkEventsView events={events} /> : null}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <I18nProvider i18n={i18n}>
    <Screen />
  </I18nProvider>,
);
