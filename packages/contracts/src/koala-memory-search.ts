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
   * `risposta`: an agent searched, opened the sources and answered. `elenco`: no model is
   * connected (or it could not answer), these are the results of the search.
   */
  kind: z.enum(["risposta", "elenco"]),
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

export const koalaMemoryContract = {
  /** Whether this installation has the search over every deposit; without it, only the sheets' own. */
  status: oc.output(z.object({ enabled: z.boolean() })),
  search: oc
    .input(z.object({ query: question, deposit: KoalaMemoryDepositSchema.optional() }))
    .output(
      z.object({ sources: z.array(KoalaMemorySourceSchema), mode: KoalaMemorySearchModeSchema }),
    ),
  ask: oc.input(z.object({ question })).output(KoalaMemoryAnswerSchema),
};
