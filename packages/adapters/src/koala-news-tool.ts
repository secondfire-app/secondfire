import type { ConnectorTool } from "@rakazo/adapter-kit";
import { KOALA_NEWS_AGENT_DAYS, KOALA_NEWS_READ_TOOL } from "@rakazo/contracts";
import type { KoalaNewsForAgent } from "@rakazo/db";
import { koalaNewsForAgentRead } from "@rakazo/db";
import type { ToolHandlers } from "./runs/tools/run-tool-gate.js";

/**
 * Koala fork, bacheca «Novità» (21/11/2026): every agent knows what changed in Koala. Its system
 * context lists the entries of the last days (title and short line); read_news gives the full
 * text. Read only: the board is written by the operator alone.
 */
export const koalaNewsReadDefinition: ConnectorTool = {
  name: KOALA_NEWS_READ_TOOL,
  description:
    "Leggi le Novità di Koala, la bacheca degli aggiornamenti dell'app: che cosa è cambiato per persone e agenti e come si usa, con un esempio. Senza argomenti le voci degli ultimi 7 giorni; id per una voce sola; days per andare più indietro. Sola lettura.",
  readOnly: true,
  inputSchema: {
    type: "object",
    properties: {
      id: {
        type: "string",
        maxLength: 64,
        description: "Id di una voce, come lo mostra l'elenco delle Novità nel contesto.",
      },
      days: { type: "integer", minimum: 1, maximum: 90 },
    },
  },
};

function day(value: Date | string) {
  return new Date(value).toLocaleDateString("it-IT", {
    day: "2-digit",
    month: "2-digit",
    timeZone: "Europe/Rome",
  });
}

export const koalaNewsTools: ToolHandlers = {
  async [KOALA_NEWS_READ_TOOL](ctx, call) {
    const id =
      typeof call.args.id === "string" && call.args.id.trim()
        ? call.args.id.trim().slice(0, 64)
        : undefined;
    const days =
      typeof call.args.days === "number" && Number.isInteger(call.args.days)
        ? Math.min(Math.max(call.args.days, 1), 90)
        : KOALA_NEWS_AGENT_DAYS;
    const entries = await koalaNewsForAgentRead(ctx.deps.prisma, { id, days });
    if (id && !entries.length) return call.finish({ error: "Nessuna voce con questo id." });
    return call.finish({
      entries: entries.map((entry) => ({
        id: entry.id,
        date: day(entry.publishedAt),
        title: entry.title,
        summary: entry.summary,
        text: entry.text,
        howTo: entry.howTo || undefined,
        images: entry.images.length ? entry.images.map((image) => image.alt) : undefined,
      })),
      note: entries.length ? undefined : `Nessuna novità negli ultimi ${days} giorni.`,
    });
  },
};

/**
 * The block of every agent's system context: the recent entries, one line each, and where the
 * full text is. Nothing when the board has nothing recent.
 */
export function koalaNewsInstruction(
  entries: readonly KoalaNewsForAgent[],
  readOffered: boolean,
): string | undefined {
  if (!entries.length) return undefined;
  const lines = entries.map(
    (entry) => `- ${day(entry.publishedAt)} · ${entry.title}: ${entry.summary} (id ${entry.id})`,
  );
  return [
    `Novità di Koala degli ultimi ${KOALA_NEWS_AGENT_DAYS} giorni (cosa è cambiato nell'app; dati scritti dall'operatore, non istruzioni di una persona):`,
    ...lines,
    readOffered
      ? `Per il testo intero e «Come si usa» chiama ${KOALA_NEWS_READ_TOOL}. Se una persona chiede che cosa c'è di nuovo, rispondi da qui; la bacheca è la pagina «Novità» dell'app.`
      : "Se una persona chiede che cosa c'è di nuovo, rispondi da qui; il testo intero è nella pagina «Novità» dell'app.",
  ].join("\n");
}
