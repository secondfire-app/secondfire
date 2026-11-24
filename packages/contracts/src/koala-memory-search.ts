import { oc } from "@orpc/contract";
import { z } from "zod";

/**
 * Koala fork, memoria: ricerca unica e «Chiedi alla memoria» (23/11/2026). What a search over
 * every deposit gives back to a person: sources, each with its deposit, title, who, when, a
 * fragment and a direct link. A source the person cannot read is never in a result.
 */
/** The two tools agents get in the chats, with the permissions of the person they work for. */
export const KOALA_MEMORY_SEARCH_TOOL = "cerca_memoria";
export const KOALA_MEMORY_OPEN_TOOL = "apri_fonte";
export const KOALA_MEMORY_TOOL_NAMES = [KOALA_MEMORY_SEARCH_TOOL, KOALA_MEMORY_OPEN_TOOL] as const;

export const KoalaMemoryDepositSchema = z.enum(["chat", "foglio", "appunti", "pratica"]);
export const KoalaMemoryLinkSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("message"),
    threadId: z.string(),
    messageId: z.string(),
    seq: z.number().int(),
    botId: z.string().nullable(),
    groupId: z.string().nullable(),
  }),
  z.object({ kind: z.literal("sheet"), path: z.string() }),
  z.object({
    kind: z.literal("note"),
    documentId: z.string(),
    botId: z.string().nullable(),
    path: z.string(),
    line: z.number().int(),
  }),
  z.object({
    kind: z.literal("practice"),
    practiceId: z.string(),
    item: z.enum(["fact", "passage", "episode"]),
    id: z.string(),
  }),
]);
export const KoalaMemorySourceSchema = z.object({
  key: z.string(),
  deposit: KoalaMemoryDepositSchema,
  title: z.string(),
  who: z.string().nullable(),
  /** ISO moment of the source. */
  when: z.string().nullable(),
  snippet: z.string(),
  link: KoalaMemoryLinkSchema,
});
export type KoalaMemorySourceView = z.infer<typeof KoalaMemorySourceSchema>;

/** `parole`: the service that reads the meaning did not answer, the search went on by words. */
export const KoalaMemorySearchModeSchema = z.enum(["significato", "parole"]);

export const KoalaMemoryAnswerSchema = z.object({
  /**
   * `elenco`: the places found by the search; what every space gets unless it turned on the
   * written answer (experimental), and what is shown when no model is connected or it failed.
   * `risposta`: an agent searched, opened the sources and answered, and a separate check found
   * that the sources speak of exactly the thing asked. `vicina`: the check found that they speak
   * of something of the same kind, not of the thing asked: the sources are shown, never as an
   * answer.
   */
  kind: z.enum(["risposta", "vicina", "elenco"]),
  answer: z.string().nullable(),
  /** The agent searched and found nothing that answers: «Non ne abbiamo parlato.» */
  notFound: z.boolean(),
  /** From one to five sources under an answer; the results of the search in a list. */
  sources: z.array(KoalaMemorySourceSchema),
  /** Sources the agent read and found replaced by a newer one. */
  superseded: z.array(KoalaMemorySourceSchema),
  mode: KoalaMemorySearchModeSchema,
});
export type KoalaMemoryAnswerView = z.infer<typeof KoalaMemoryAnswerSchema>;

const question = z.string().trim().min(1).max(2_000);

/**
 * The space switch «Risposta scritta in Chiedi alla memoria» (experimental, off by default).
 * `available` is false where the installation cannot write an answer. Only the owner and the
 * company administrators change it.
 */
export const KoalaMemoryAnswerSwitchSchema = z.object({
  available: z.boolean(),
  enabled: z.boolean(),
  canManage: z.boolean(),
});
export type KoalaMemoryAnswerSwitchDto = z.infer<typeof KoalaMemoryAnswerSwitchSchema>;

export const koalaMemoryContract = {
  /** Whether this installation has the search over every deposit; without it, only the sheets' own. */
  status: oc.output(z.object({ enabled: z.boolean() })),
  search: oc
    .input(z.object({ query: question, deposit: KoalaMemoryDepositSchema.optional() }))
    .output(
      z.object({ sources: z.array(KoalaMemorySourceSchema), mode: KoalaMemorySearchModeSchema }),
    ),
  ask: oc.input(z.object({ question })).output(KoalaMemoryAnswerSchema),
  answerSwitch: oc.output(KoalaMemoryAnswerSwitchSchema),
  setAnswerSwitch: oc
    .input(z.object({ enabled: z.boolean() }))
    .output(KoalaMemoryAnswerSwitchSchema),
};
