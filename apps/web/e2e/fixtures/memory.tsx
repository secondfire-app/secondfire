import { I18nProvider } from "@lingui/react";
import type { MemorySheetDocument } from "@rakazo/contracts";
import { parseMemorySheet } from "@rakazo/core";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { activateUiLocale, i18n } from "../../src/lib/locale/i18n";
import type { RpcClient } from "../../src/lib/query/rpc";
import { MemoryRoutePage } from "../../src/pages/memory/koala-memory-route";
import { MemoryPage } from "../../src/pages/memory/MemoryPage";
import "../../src/styles.css";

// Browser-only fixture: no session, database, filesystem or network calls.
const params = new URLSearchParams(location.search);
const count = Number(params.get("count") ?? 42);
document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";
const folders = ["Legale", "Amministrazione", "Koala Manager"];
const colors = ["#2A92FE", "#00C972", "#FF781C"];
const agentIndex = (index: number) => (index + (count === 7 ? 1 : 0)) % 3;
const paths = Array.from(
  { length: count },
  (_, i) => `${folders[agentIndex(i)]!.toLowerCase()}/${i < 3 ? "lezioni" : `foglio-${i}`}.md`,
);
const documents: MemorySheetDocument[] = paths.map((path, i) => {
  const content = `Detto da: Marta Bianchi\nQuando: 2026-11-15\n\n# ${i < 3 ? `Lezioni di ${folders[agentIndex(i)]}` : count === 7 && i === 3 ? "Cliente Officine Verdi" : count === 7 && i === 6 ? "Fatture aperte" : `Accordo inventato ${i}`}\n\nIndicazioni inventate per leggere e confrontare i fogli della memoria.\n\n## Accordi in corso\n\nQuesto foglio rimanda a [un altro accordo](<../${paths[(i + 3) % count]}>) e alle [lezioni](<../${paths[i % 3]}>). ${i % 13 === 0 ? `[Un altro agente](<../${paths[(i + 1) % count]}>)` : ""}\n\n## Da ricordare\n\n- Verificare il testo prima di condividerlo.\n- Chiedere conferma per le scadenze.\n\n## Che cosa abbiamo imparato\n\nUna telefonata chiarisce le aspettative prima di scrivere.`;
  return {
    ...parseMemorySheet(path, content),
    agentName: folders[agentIndex(i)]!,
    content,
    color: colors[agentIndex(i)]!,
    updatedAt: "2026-11-15T10:00:00Z",
    revision: "1",
  };
});
const rpc = {
  memorySheets: {
    list: async ({ query = "" }: { query?: string }) => ({
      sheets: documents.filter((sheet) =>
        `${sheet.title} ${sheet.description} ${sheet.content}`
          .toLowerCase()
          .includes(query.toLowerCase()),
      ),
      skipped: 0,
    }),
    read: async ({ path }: { path: string }) => documents.find((sheet) => sheet.path === path)!,
    write: async (input: { path: string; content: string; expectedRevision: string | null }) => {
      const index = documents.findIndex((sheet) => sheet.path === input.path);
      if ((documents[index]?.revision ?? null) !== input.expectedRevision)
        throw { code: "CONFLICT" };
      const content =
        input.expectedRevision === null
          ? `Detto da: Marta Bianchi\nQuando: 2026-11-15\n\n${input.content}`
          : input.content;
      const sheet = {
        ...parseMemorySheet(input.path, content),
        agentName:
          folders.find((name) => name.toLowerCase() === input.path.split("/")[0]!.toLowerCase()) ??
          "Legale",
        content,
        color: colors[folders.indexOf(input.path.split("/")[0]!)] ?? "#8A8A8A",
        updatedAt: "2026-11-15T10:00:00Z",
        revision: `${Number(input.expectedRevision ?? 0) + 1}`,
      };
      if (index < 0) documents.push(sheet);
      else documents[index] = sheet;
      return sheet;
    },
  },
} as unknown as RpcClient;

void activateUiLocale("it").then(() =>
  createRoot(document.getElementById("root")!).render(
    <I18nProvider i18n={i18n}>
      <div style={{ height: "100dvh", display: "flex" }}>
        <aside
          className="hidden md:block"
          style={{
            width: 316,
            flexShrink: 0,
            background: "var(--sidebar)",
            padding: "60px 10px 0",
          }}
        >
          <div
            className="koala-memory-nav"
            aria-current="page"
            style={{ height: 44, borderRadius: 12, padding: "12px 28px" }}
          >
            Memoria
          </div>
        </aside>
        {/* ?routed=1: as in the app, the open sheet lives in the address (browser Back). */}
        {params.has("routed") ? (
          <BrowserRouter>
            <MemoryRoutePage rpc={rpc} onOpenNavigation={() => {}} />
          </BrowserRouter>
        ) : (
          <MemoryPage rpc={rpc} onOpenNavigation={() => {}} />
        )}
      </div>
    </I18nProvider>,
  ),
);
