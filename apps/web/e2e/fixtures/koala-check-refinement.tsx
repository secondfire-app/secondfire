import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { KoalaCheck, KoalaCheckOutcome } from "@rakazo/contracts";
import { createRoot } from "react-dom/client";
import { activateUiLocale } from "../../src/lib/locale/i18n";
import { KoalaCheckRow } from "../../src/pages/shell/koala-check-row";
import "../../src/styles.css";

await activateUiLocale("it");
const now = new Date("2026-11-16T11:00:00Z");
const outcome: KoalaCheckOutcome = {
  id: "outcome",
  checkId: "check",
  status: "done",
  verdict: "failed",
  reason: "Risposta inventata",
  launchedBy: { userId: "marta", name: "Marta Bianchi" },
  modelProvider: "invented",
  modelId: "invented",
  thinkingLevel: null,
  promptVersion: "invented",
  seriesId: null,
  createdAt: "2026-11-16T09:00:00Z",
  startedAt: "2026-11-16T09:00:00Z",
  finishedAt: "2026-11-16T09:01:00Z",
};
const check: KoalaCheck = {
  id: "check",
  botId: "agent",
  situation: "Arriva una richiesta di rimborso.",
  expectedRule: "Chiede conferma prima di agire.",
  sourceMessageId: null,
  createdBy: { userId: "marta", name: "Marta Bianchi" },
  createdAt: "2026-11-14T09:00:00Z",
  updatedAt: "2026-11-16T09:01:00Z",
  state: "idle",
  latest: outcome,
  lastVerdict: outcome,
};
const noop = () => {};
createRoot(document.getElementById("root")!).render(
  <I18nProvider i18n={i18n}>
    <main className="p-3">
      <h1 className="mb-4 text-lg font-semibold">Controlli</h1>
      <ul>
        <KoalaCheckRow
          check={check}
          open={false}
          now={now}
          onToggle={noop}
          onRun={noop}
          onEdit={noop}
          onDelete={noop}
        />
      </ul>
    </main>
  </I18nProvider>,
);
