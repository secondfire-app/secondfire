import { randomUUID } from "node:crypto";
import type { AgentRunRequest, AgentRuntime } from "@rakazo/adapter-kit";
import type { KoalaMemoryAnswer, KoalaMemoryTimeMode } from "./koala-memory-ask.js";
import {
  KOALA_MEMORY_ASK_TIMEOUT_MS,
  KOALA_MEMORY_NOT_FOUND,
  koalaAskMemory,
} from "./koala-memory-ask.js";
import type {
  KoalaMemoryActor,
  KoalaMemorySearchDeps,
  KoalaMemorySource,
} from "./koala-memory-search.js";

/**
 * Koala fork, memoria: the check before the written answer of «Chiedi alla memoria»
 * (23/11/2026). The agent that searches was measured on 40 blind questions: when the answer
 * was not in the memory, three times out of twelve it answered with the fact of a neighbour
 * (the penalty of another supplier, the price of another supplier, the rate for another zone).
 *
 * So an answer is not shown until a separate request to the model has checked it. That request
 * has its own instructions and none of the agent's conversation: it receives only the question,
 * the proposed answer and the text of the sources the answer names, and says, for each thing the
 * question names (who, what, where, when), whether the sources speak of exactly that. If one
 * does not: no written answer.
 *
 * - `risposta`: everything matches; the answer is shown, with its sources.
 * - `vicina`: the sources speak of something of the same kind, not of the thing asked. The
 *   person reads «Non ho trovato questo. Ho trovato una cosa vicina:» and the sources, never
 *   presented as an answer.
 * - `niente`: «Non ne abbiamo parlato.», and no source.
 *
 * The check costs one request: with the agent's eight, nine at most for a question.
 */
export const KOALA_MEMORY_CHECK_PURPOSE = "chiedi alla memoria: controllo";
export const KOALA_MEMORY_NEAR = "Non ho trovato questo. Ho trovato una cosa vicina:";
/** What the check reads of one source, at most: a long sheet is cut, the model is told. */
export const KOALA_MEMORY_CHECK_SOURCE_CHARS = 6_000;
/** Of the time a question is given, this much is kept for the check: the agent gets the rest. */
export const KOALA_MEMORY_CHECK_RESERVE_MS = 15_000;

export type KoalaMemoryCheckVerdict = "risponde" | "vicina" | "niente";
export type KoalaMemoryOutcome = "risposta" | "vicina" | "niente";

export function koalaMemoryCheckInstructions() {
  return `Sei un controllore. Ricevi una DOMANDA fatta da una persona di un'azienda, una RISPOSTA proposta e il testo delle FONTI che la risposta cita. Non hai altro e non puoi cercare. Devi dire se le fonti rispondono davvero a quella domanda. Non devi migliorare la risposta.

Come fai:
1. Elenca le cose nominate nella domanda che restringono la risposta: chi (una persona, un fornitore, un cliente, una banca, un trasportatore), che cosa (un prodotto, un materiale, una macchina, un contratto, una voce di costo), dove (una zona, una sede, una destinazione), quando (un anno, un mese, un periodo), e quale dato si chiede (un prezzo, una penale, un tasso, una data, un nome, una quantità).
2. Per ognuna guarda nelle fonti se il dato della risposta è detto proprio di quella: lo stesso fornitore, lo stesso cliente, lo stesso prodotto, la stessa zona, lo stesso periodo, lo stesso tipo di dato.
3. Chi chiede può usare parole diverse dalla fonte: un sinonimo, un soprannome, una descrizione al posto del nome. Se è chiaramente la stessa cosa, torna.
4. Un'altra cosa dello stesso genere non torna: un altro fornitore, un altro cliente, un'altra zona, un altro anno, un altro materiale, una voce più larga o più stretta di quella chiesta.
5. Se la fonte non dice di chi o di che cosa è il dato, non torna: non indovinare e non usare quello che sai tu.
6. «Ultimo», «adesso», «alla fine», «com'è finita»: dalle sole fonti non puoi sapere se esiste qualcosa di più nuovo. Se la fonte parla della stessa cosa, torna.
7. Se la risposta dice che il dato non c'è, non è indicato o non risulta, le fonti non rispondono.

Scrivi così, e nient'altro:
COSE:
- <cosa nominata nella domanda>: torna | non torna (<che cosa dice la fonte, in poche parole>)
ESITO: RISPONDE | VICINA | NIENTE

RISPONDE: tutte le cose tornano e la risposta dà il dato chiesto.
VICINA: almeno una cosa non torna, oppure il dato chiesto manca, ma le fonti parlano di una cosa dello stesso genere o dello stesso argomento.
NIENTE: le fonti non c'entrano con la domanda.`;
}

export type KoalaMemoryCheckSource = {
  title: string;
  deposit: string;
  who: string | null;
  when: string | null;
  text: string;
};

/** What the check receives: nothing of the agent's conversation, no key, no tool. */
export function koalaMemoryCheckPrompt(
  question: string,
  answer: string,
  sources: readonly KoalaMemoryCheckSource[],
) {
  const body = sources
    .map((source, index) => {
      const cut = source.text.length > KOALA_MEMORY_CHECK_SOURCE_CHARS;
      const head = [
        `FONTE ${index + 1}`,
        source.deposit,
        source.title,
        source.who,
        source.when?.slice(0, 10),
      ]
        .filter(Boolean)
        .join(" · ");
      return `${head}\n${source.text.slice(0, KOALA_MEMORY_CHECK_SOURCE_CHARS)}${cut ? "\n[testo tagliato]" : ""}`;
    })
    .join("\n\n");
  return `DOMANDA:\n${question.slice(0, 2_000)}\n\nRISPOSTA PROPOSTA:\n${answer.slice(0, 4_000)}\n\nFONTI:\n${body}`;
}

// The line of the verdict, also when the model dresses it («**ESITO:** VICINA»).
const VERDICT = /^[\s>*_#-]*ESITO[\s*_]*:[\s*_]*(RISPONDE|VICINA|NIENTE)\b/im;

/** The verdict the check wrote, or null when it wrote none: then no answer is shown. */
export function koalaMemoryReadCheck(raw: string): KoalaMemoryCheckVerdict | null {
  const found = VERDICT.exec(raw)?.[1]?.toLowerCase();
  // A line that says a thing does not match beats a verdict that forgot it.
  if (found === "risponde" && /:\s*non torna\b/i.test(raw)) return "vicina";
  return found === "risponde" || found === "vicina" || found === "niente" ? found : null;
}

export type KoalaMemoryCheck = {
  verdict: KoalaMemoryCheckVerdict | null;
  /** What the check wrote: the things of the question and whether each matches. */
  raw: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  reasoningTokens: number;
  ms: number;
  error?: string;
};

type AskDeps = KoalaMemorySearchDeps & { runtime: AgentRuntime; model: AgentRunRequest["model"] };

/** One request, no tools, its own instructions. */
export async function koalaCheckMemoryAnswer(
  deps: Pick<AskDeps, "runtime" | "model">,
  actor: KoalaMemoryActor,
  input: { question: string; answer: string; sources: readonly KoalaMemoryCheckSource[] },
  options: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<KoalaMemoryCheck> {
  const id = randomUUID();
  const usage = {
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    reasoningTokens: 0,
  };
  const onUsage: NonNullable<AgentRunRequest["onUsage"]> = (event) => {
    usage.requests++;
    usage.inputTokens += event.inputTokens ?? 0;
    usage.outputTokens += event.outputTokens ?? 0;
    usage.cacheReadTokens += event.cacheReadTokens ?? 0;
    usage.reasoningTokens += event.reasoningTokens ?? 0;
  };
  const controller = new AbortController();
  const stop = () => controller.abort();
  options.signal?.addEventListener("abort", stop, { once: true });
  let timedOut = false;
  const deadline = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, options.timeoutMs ?? KOALA_MEMORY_ASK_TIMEOUT_MS);
  let raw = "";
  let askedTool = false;
  let error: string | undefined;
  const started = performance.now();
  try {
    for await (const event of deps.runtime.run(
      {
        botId: id,
        threadId: id,
        runId: id,
        instructions: koalaMemoryCheckInstructions(),
        prompt: koalaMemoryCheckPrompt(input.question, input.answer, input.sources),
        gatewayPurpose: KOALA_MEMORY_CHECK_PURPOSE,
        history: [],
        tools: [],
        model: deps.model,
        onUsage,
        // The check has no tool: a model that asks for one is stopped, and nothing is shown.
        executeTool: async () => {
          askedTool = true;
          controller.abort();
          return { errore: "Nessuno strumento." };
        },
      },
      {
        operationId: id,
        traceId: id,
        spaceId: actor.spaceId,
        userId: actor.userId,
        signal: controller.signal,
      },
    )) {
      if (controller.signal.aborted) break;
      if (event.type === "usage" && !event.accounted) await onUsage(event);
      if (event.type === "turn") raw = "";
      if (event.type === "text") raw += event.text;
      if (event.type === "done" && event.text && !raw) raw = event.text;
      // One request: a second one is never waited for.
      if (usage.requests > 1) controller.abort();
    }
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught);
  } finally {
    clearTimeout(deadline);
    options.signal?.removeEventListener("abort", stop);
    await deps.runtime.abort(id);
  }
  if (timedOut) error = "Tempo scaduto: il controllo è stato fermato.";
  if (askedTool) error = "Il controllo ha chiesto uno strumento: nessuna risposta mostrata.";
  const verdict = error ? null : koalaMemoryReadCheck(raw);
  return {
    verdict,
    raw: raw.trim(),
    ...usage,
    ms: Math.round(performance.now() - started),
    ...(error
      ? { error }
      : verdict
        ? {}
        : { error: "Il controllo non ha scritto un esito: nessuna risposta mostrata." }),
  };
}

export type KoalaMemoryChecked = KoalaMemoryAnswer & {
  /** What the person gets. Without a check that says «risponde», never `risposta`. */
  outcome: KoalaMemoryOutcome;
  /** The sources the agent named before the check: kept to count what the check blocks. */
  proposed: KoalaMemorySource[];
  /** Absent when the agent itself found nothing: then nothing is checked. */
  check?: KoalaMemoryCheck;
};

/**
 * A question, the product's way: the agent searches and proposes, the check decides. Requests,
 * tokens and time are the sum of the two. `error` is set when either failed: then the caller
 * shows the list of the places found, as with no model.
 */
export async function koalaAnswerMemory(
  deps: AskDeps,
  actor: KoalaMemoryActor,
  question: string,
  options: {
    time?: KoalaMemoryTimeMode;
    today?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {},
): Promise<KoalaMemoryChecked> {
  const budget = options.timeoutMs ?? KOALA_MEMORY_ASK_TIMEOUT_MS;
  const started = performance.now();
  const proposed = await koalaAskMemory(deps, actor, question, {
    ...options,
    timeoutMs: Math.max(1_000, budget - KOALA_MEMORY_CHECK_RESERVE_MS),
  });
  const silent = {
    ...proposed,
    answer: KOALA_MEMORY_NOT_FOUND,
    sources: [],
    superseded: [],
    texts: {},
  };
  if (proposed.error)
    return { ...silent, notFound: true, outcome: "niente", proposed: proposed.sources };
  if (proposed.notFound) return { ...proposed, outcome: "niente", proposed: [] };
  const check = await koalaCheckMemoryAnswer(
    deps,
    actor,
    {
      question,
      answer: proposed.answer,
      sources: proposed.sources.map((source) => ({
        title: source.title,
        deposit: source.deposit,
        who: source.who,
        when: source.when,
        text: proposed.texts[source.key] ?? source.snippet,
      })),
    },
    {
      signal: options.signal,
      timeoutMs: Math.max(1_000, budget - (performance.now() - started)),
    },
  );
  const total = {
    requests: proposed.requests + check.requests,
    inputTokens: proposed.inputTokens + check.inputTokens,
    outputTokens: proposed.outputTokens + check.outputTokens,
    cacheReadTokens: proposed.cacheReadTokens + check.cacheReadTokens,
    reasoningTokens: proposed.reasoningTokens + check.reasoningTokens,
    ms: Math.round(performance.now() - started),
  };
  const kept = { proposed: proposed.sources, check, ...total };
  if (check.verdict === "risponde") return { ...proposed, ...kept, outcome: "risposta" };
  if (check.verdict === "vicina")
    return {
      ...proposed,
      ...kept,
      answer: "",
      notFound: false,
      superseded: [],
      outcome: "vicina",
    };
  return {
    ...silent,
    ...kept,
    notFound: true,
    outcome: "niente",
    ...(check.error ? { error: check.error } : {}),
  };
}
