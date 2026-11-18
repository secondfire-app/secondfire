import { I18nProvider } from "@lingui/react";
import type { AwaySummaryRow } from "@rakazo/contracts";
import { koalaAppearanceForIndex } from "@rakazo/contracts";
import { BotAvatar } from "@rakazo/ui-web";
import { Bell, Library, PanelLeft, Plus, Search } from "lucide-react";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { activateUiLocale, i18n } from "../../src/lib/locale/i18n";
import {
  AwaySummaryCard,
  AwaySummaryPage,
  awaySummaryChatPath,
} from "../../src/pages/away-summary/AwaySummaryPage";
import "../../src/styles.css";

// Browser-only invented data. Components and tokens are the production ones; no network API.
const params = new URLSearchParams(location.search);
const scenario = params.get("scenario") ?? "three";
document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";
const names = [
  "Amministrazione",
  "Legale",
  "Segreteria",
  "Assistenza",
  "Marketing",
  "Acquisti",
  "Vendite",
];
const colors = ["#00C972", "#2A92FE", "#19B4A8", "#FFB13C", "#FF375F", "#8A8A8A", "#B58C64"];
const definitions: Array<
  [number, AwaySummaryRow["group"], AwaySummaryRow["task"], string, string]
> = [
  [
    0,
    "waiting",
    { kind: "request", text: "Solleciti del lunedì" },
    "Posso mandare il secondo sollecito a Gamma Srl? Il ritardo è di 45 giorni.",
    "2026-11-14T18:05:00Z",
  ],
  [
    1,
    "waiting",
    { kind: "handoff", from: "Vendite", text: "contratto Tessitura Valli" },
    "Mi serve sapere se la penale resta al 5% o scende al 3%.",
    "2026-11-15T07:12:00Z",
  ],
  [
    2,
    "failed",
    { kind: "request", text: "Agenda della settimana" },
    "Non riesco ad aprire il calendario: l’accesso è scaduto.",
    "2026-11-15T06:00:00Z",
  ],
  [
    3,
    "done",
    { kind: "message", from: "Studio Ferri" },
    "Ho spiegato come rifare l’accesso e ho chiesto conferma.",
    "2026-11-15T07:03:00Z",
  ],
  [
    4,
    "done",
    { kind: "request", text: "Notizie del mattino" },
    "Tre articoli sul settore, il primo riguarda i nuovi incentivi.",
    "2026-11-15T06:30:00Z",
  ],
  [
    5,
    "done",
    { kind: "handoff", from: "Vendite", text: "ordine dei ricambi" },
    "Ordine mandato ad Alfa Utensili, consegna prevista giovedì.",
    "2026-11-14T20:14:00Z",
  ],
  [
    0,
    "done",
    { kind: "request", text: "Chiusura del giorno" },
    "Registrate 6 fatture, nessuna differenza con la banca.",
    "2026-11-14T19:00:00Z",
  ],
  [
    6,
    "done",
    { kind: "message", from: "Officine Rossi" },
    "Ho risposto con il preventivo per i dieci ricambi e la data di consegna.",
    "2026-11-14T17:52:00Z",
  ],
];
let initial: AwaySummaryRow[] = definitions.map(
  ([agent, group, task, preview, occurredAt], index) => ({
    runId: `run-${index}`,
    botId: `agent-${agent}`,
    botName: names[agent]!,
    color: colors[agent]!,
    koalaAppearance: koalaAppearanceForIndex(agent),
    group,
    task,
    preview,
    hasAttachment: false,
    occurredAt,
    threadId: `chat-${agent}`,
    groupId: index === 0 ? "direction" : null,
    groupName: index === 0 ? "Direzione" : null,
    messageId: `message-${index}`,
  }),
);
if (scenario === "done") initial = initial.filter((row) => row.group === "done").slice(0, 2);
if (scenario === "waiting") initial = initial.filter((row) => row.group === "waiting");
if (scenario === "empty") initial = [];
if (scenario === "many") {
  initial = [
    ...initial.slice(0, 3),
    { ...initial[0]!, runId: "waiting-extra" },
    { ...initial[2]!, runId: "failed-extra" },
    ...Array.from({ length: 25 }, (_, index) => ({
      ...initial[3 + (index % 5)]!,
      runId: `done-${index}`,
    })),
  ];
}
function Fixture() {
  const [rows, setRows] = useState(initial);
  const [open, setOpen] = useState(params.get("rest") !== "1");
  const [target, setTarget] = useState("");
  const summary = {
    since: params.get("hour") === "1" ? "2026-11-14T00:05:00Z" : "2026-11-14T17:40:00Z",
    asOf: "2026-11-15T09:00:00Z",
    hasMore: false,
    rows,
  };
  return (
    <div className="away-fixture" data-open={open || undefined}>
      <aside className="away-fixture-sidebar">
        <div className="away-fixture-toolbar">
          <Search size={19} />
          <Bell size={19} />
          <PanelLeft size={19} />
          <Plus size={22} />
        </div>
        <div className="away-fixture-memory">
          <Library size={18} />
          Memoria
        </div>
        <AwaySummaryCard
          summary={summary}
          active={open}
          mini={params.get("mini") === "1"}
          onOpen={() => setOpen(true)}
        />
        <div className="away-fixture-section">Agenti</div>
        {names.map((name, i) => (
          <div className="away-fixture-agent" key={name}>
            <BotAvatar
              identity={`agent-${i}`}
              color={colors[i]!}
              koalaAppearance={koalaAppearanceForIndex(i)}
              size={32}
            />
            <span>{name}</span>
          </div>
        ))}
        <div className="away-fixture-connect">
          M<span>Collega app</span>
        </div>
      </aside>
      <main>
        {open ? (
          <AwaySummaryPage
            summary={summary}
            now={new Date("2026-11-15T09:00:00Z")}
            onBack={() => setOpen(false)}
            onOpen={(row) => {
              setTarget(awaySummaryChatPath(row));
              setOpen(false);
            }}
            onAcknowledge={async () => {
              const pending = rows.filter((row) => row.group === "waiting");
              setRows(pending);
              if (!pending.length) setOpen(false);
            }}
          />
        ) : (
          <div data-chat-target={target} className="away-fixture-chat">
            {target ? "Chat aperta" : ""}
          </div>
        )}
      </main>
    </div>
  );
}
const style = document.createElement("style");
style.textContent = `.away-fixture{display:flex;height:100%;background:var(--background)}.away-fixture-sidebar{width:316px;flex-shrink:0;display:flex;flex-direction:column;background:var(--sidebar);border-right:1px solid var(--border)}.away-fixture main{display:flex;min-width:0;flex:1}.away-fixture-toolbar{height:64px;display:flex;align-items:center;justify-content:flex-end;gap:20px;padding:0 24px}.away-fixture-memory{display:flex;align-items:center;gap:26px;padding:0 32px;height:46px;font-size:14px;font-weight:500}.away-fixture-section{margin:22px 20px 12px;color:var(--muted-foreground);font-size:13px}.away-fixture-agent{height:60px;display:flex;align-items:center;gap:22px;padding:0 24px;font-size:14px;font-weight:500}.away-fixture-connect{margin-top:auto;padding:12px 16px;display:flex;gap:16px;align-items:center}.away-fixture-connect span{flex:1;border-radius:12px;padding:12px;background:var(--sidebar-accent);font-size:14px;font-weight:500}.away-fixture-chat{flex:1}@media(max-width:767px){.away-fixture-sidebar{width:100%;border:0}.away-fixture[data-open] .away-fixture-sidebar{display:none}.away-fixture:not([data-open]) main{display:none}}`;
document.head.append(style);
void activateUiLocale("it").then(() =>
  createRoot(document.getElementById("root")!).render(
    <I18nProvider i18n={i18n}>
      <Fixture />
    </I18nProvider>,
  ),
);
