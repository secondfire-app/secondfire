import type { ConnectorTool } from "@rakazo/adapter-kit";
import {
  KOALA_MEMORY_NOTE_MAX_CHARS,
  KOALA_MEMORY_NOTE_TOOL,
  KOALA_MEMORY_NOTES_PER_TURN,
} from "@rakazo/contracts";
import { addKoalaMemoryWriterNote, countKoalaMemoryWriterNotes } from "@rakazo/db";
import { koalaOutsideThisTurn } from "./koala-outside-this-turn.js";
import type { ToolHandlers } from "./runs/tools/run-tool-gate.js";

/**
 * Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026). In a space whose switch is on an
 * agent does not write the memory: it leaves one line for the writer, which reads it with the chat
 * as something the agent found, never as what a person said. Offered only there (see
 * selectBuiltinToolsForRun); in a space with the switch off the call is refused.
 */
export const koalaMemoryNoteDefinition: ConnectorTool = {
  name: KOALA_MEMORY_NOTE_TOOL,
  description: `Lascia una nota a chi tiene la memoria dell'azienda: un fatto solo, breve, con nomi e numeri esatti (al massimo ${KOALA_MEMORY_NOTE_MAX_CHARS} caratteri). Non scrive la memoria: chi la tiene legge la nota insieme a questa chat e decide. Usala quando una cosa va ricordata e non è scritta nei messaggi della chat. Quello che le persone dicono in chat viene già letto: non serve una nota.`,
  inputSchema: {
    type: "object",
    properties: {
      nota: {
        type: "string",
        maxLength: KOALA_MEMORY_NOTE_MAX_CHARS,
        description: "Il fatto da ricordare, in una riga.",
      },
    },
    required: ["nota"],
  },
};

export const koalaMemoryNoteTools: ToolHandlers = {
  async [KOALA_MEMORY_NOTE_TOOL](ctx, call) {
    const text =
      typeof call.args.nota === "string" ? call.args.nota.replace(/\s+/g, " ").trim() : "";
    if (!text) return call.finish({ error: "Scrivi in «nota» il fatto da ricordare." });
    if (text.length > KOALA_MEMORY_NOTE_MAX_CHARS)
      return call.finish({
        error: `Una nota è un fatto solo: al massimo ${KOALA_MEMORY_NOTE_MAX_CHARS} caratteri.`,
      });
    if (
      (await countKoalaMemoryWriterNotes(ctx.deps.prisma, ctx.runId)) >= KOALA_MEMORY_NOTES_PER_TURN
    )
      return call.finish({
        error: `Hai già lasciato ${KOALA_MEMORY_NOTES_PER_TURN} note in questo turno. Le altre cose scrivile nel messaggio: viene letto.`,
      });
    const left = await addKoalaMemoryWriterNote(ctx.deps.prisma, {
      spaceId: ctx.run.spaceId,
      threadId: ctx.thread.id,
      botId: ctx.bot.id,
      runId: ctx.runId,
      content: text,
      // A note written after a web page, an email or a file, or in a turn no person started, is
      // a finding to confirm.
      outside: await koalaOutsideThisTurn(ctx),
    });
    return call.finish(
      left
        ? { ok: true, nota: "Lasciata. Chi tiene la memoria la legge con questa chat." }
        : { error: "In questo spazio la memoria non ha uno scrittore: usa remember." },
    );
  },
};
