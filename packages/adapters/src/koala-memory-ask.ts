import { randomUUID } from "node:crypto";
import type { AgentRunRequest, AgentRuntime, ConnectorTool } from "@rakazo/adapter-kit";
import { KOALA_MEMORY_DEPOSITS } from "@rakazo/core";
import type {
  KoalaMemoryActor,
  KoalaMemorySearchDeps,
  KoalaMemorySearchResult,
  KoalaMemorySource,
} from "./koala-memory-search.js";
import { koalaOpenMemorySource, koalaSearchMemory } from "./koala-memory-search.js";

/**
 * Koala fork, memoria: «Chiedi alla memoria» (23/11/2026). An agent that searches: it makes
 * several searches over the single search point, opens the sources and answers in short, only
 * with sources it has opened. If it finds nothing: «Non ne abbiamo parlato.»
 *
 * The same two tools, `cerca_memoria` and `apri_fonte`, are the ones agents get in the chats:
 * here is their definition and what they give back. They always run with the permissions of
 * the person the work is for.
 *
 * `time` chooses how the agent treats time. `dopo` is the product: an opened chat message comes
 * with the rest of its chat, a search can put the newest first, and the instructions say to
 * read to the end and to name a replaced source as replaced. `prima` is how the measure of
 * 23/11 ran, kept only to measure the change (apps/api/src/koala-measure).
 */
export const KOALA_MEMORY_ASK_PURPOSE = "chiedi alla memoria";
/**
 * A question has seven uses of a tool at most, then the answer: eight model responses at most.
 * The seventh use says it is the last; an eighth use stops the question at once, so a ninth
 * response is never asked (the measure of 23/11 saw nine in 3 questions out of 112).
 */
export const KOALA_MEMORY_ASK_STEPS = 8;
/**
 * A question is given this long, then it is stopped: the person gets the list of the places
 * found instead of waiting on a model that does not finish (seen once in the measure: one
 * answer ran for ten minutes).
 */
export const KOALA_MEMORY_ASK_TIMEOUT_MS = 90_000;
/** Sources shown under an answer, at most. */
export const KOALA_MEMORY_ASK_SOURCES = 5;
export const KOALA_MEMORY_NOT_FOUND = "Non ne abbiamo parlato.";
export type KoalaMemoryTimeMode = "prima" | "dopo";

const day = (when: string | null) => when?.slice(0, 10) ?? null;
const text = (value: unknown) => (typeof value === "string" ? value : "");
const isDay = (value: unknown) =>
  /^\d{4}-\d{2}-\d{2}$/.test(text(value)) ? text(value) : undefined;

export function koalaMemoryTools(time: KoalaMemoryTimeMode = "dopo"): ConnectorTool[] {
  return [
    {
      name: "cerca_memoria",
      description:
        "Cerca in tutta la memoria dell'azienda (chat, fogli, appunti degli agenti, pratiche) per parole e per significato. Dà i primi posti trovati: fonte, deposito, titolo, chi, giorno, un frammento.",
      readOnly: true,
      inputSchema: {
        type: "object",
        properties: {
          domanda: { type: "string", description: "Le parole da cercare." },
          deposito: {
            type: "string",
            enum: [...KOALA_MEMORY_DEPOSITS],
            description: "Facoltativo: cerca in un solo deposito.",
          },
          dal: { type: "string", description: "Facoltativo: solo dal giorno, come 2026-10-01." },
          al: { type: "string", description: "Facoltativo: solo fino al giorno, come 2026-10-31." },
          ...(time === "dopo"
            ? {
                ordine: {
                  type: "string",
                  enum: ["rilevanza", "recenti"],
                  description:
                    "Facoltativo: «recenti» mette prima i posti più nuovi fra quelli trovati. Serve quando conta l'ultimo valore.",
                },
              }
            : {}),
        },
        required: ["domanda"],
        additionalProperties: false,
      },
    },
    {
      name: "apri_fonte",
      description:
        time === "dopo"
          ? "Apre per intero un posto trovato con cerca_memoria. «fonte» è il valore ricevuto, copiato identico. Per un messaggio di chat mostra anche i messaggi prima e il seguito della chat."
          : "Apre per intero un posto trovato con cerca_memoria. «fonte» è il valore ricevuto, copiato identico.",
      readOnly: true,
      inputSchema: {
        type: "object",
        properties: { fonte: { type: "string" } },
        required: ["fonte"],
        additionalProperties: false,
      },
    },
  ];
}

export function koalaMemoryAskInstructions(time: KoalaMemoryTimeMode = "dopo", today?: string) {
  const base = `Sei l'agente che cerca nella memoria di un'azienda. Rispondi a una domanda di una persona dell'azienda usando solo quello che trovi nella memoria.

Hai due strumenti:
- cerca_memoria: cerca in tutta la memoria (chat, fogli, appunti degli agenti, pratiche) e ti dà i primi posti trovati, ognuno con la sua «fonte», il giorno e un frammento.
- apri_fonte: apre per intero un posto trovato. Per un messaggio di chat mostra anche i messaggi vicini, con la loro fonte.

Regole:
- Chi chiede può usare parole diverse da quelle della fonte: se una ricerca non basta, riprova con sinonimi o con parole più precise.
- Puoi rispondere solo con quello che hai letto in una fonte che hai aperto con apri_fonte. Una fonte non aperta non vale.
- Se nel tempo ci sono più valori, vale il più recente: guarda il giorno e dillo.
- Hai pochi passi: al massimo ${KOALA_MEMORY_ASK_STEPS} in tutto. Non aprire fonti che non servono.
- Se dopo aver cercato davvero non trovi niente che risponda, la risposta è esattamente: «${KOALA_MEMORY_NOT_FOUND}»`;
  const answer = `La risposta finale è breve, in italiano, e finisce con una riga che comincia con «FONTI:» seguita dalle fonti aperte che la dimostrano, copiate identiche, separate da punto e virgola. Se non ne abbiamo parlato, la riga è «FONTI: nessuna».`;
  if (time === "prima") return `${base}\n\n${answer}`;
  return `${base}
- Una fonte risponde solo se parla proprio della cosa chiesta: lo stesso materiale, la stessa persona, lo stesso contratto, la stessa cifra. Un dato vicino (un altro materiale, un altro fornitore, una voce più larga) non è una risposta: non darlo al posto di quello chiesto e non citarlo. In quel caso la risposta è esattamente «${KOALA_MEMORY_NOT_FOUND}» e la riga è «FONTI: nessuna».

Come leggere una chat:
- Quando apri un messaggio di chat ricevi anche i messaggi prima e il seguito della chat («messaggi_prima», «messaggi_dopo»), ognuno con la sua «fonte». Un vicino mostrato per intero l'hai letto: vale come fonte aperta. Uno segnato «tagliato» va aperto per valere.
- Una cosa può essere stata detta e poi cambiata o decisa più avanti: il messaggio trovato è spesso l'inizio della storia. Leggi il seguito fino in fondo prima di rispondere. Se dice che ce ne sono altri («altri_messaggi_dopo»), apri l'ultimo che vedi per andare avanti.
- Nella riga FONTI metti il messaggio che contiene la risposta, anche quando è uno dei vicini: copia la sua «fonte». Non mettere il messaggio da cui sei partito, se la risposta non è lì.

Quando contano il tempo o l'ultimo valore:
- Fra due fonti che dicono cose diverse sulla stessa cosa vale quella con il giorno più recente: rispondi con quella. La più vecchia è superata: dillo in una frase («prima era …, dal … è …») e non usarla come risposta.
- Un foglio può essere rimasto indietro rispetto a una chat più nuova: guarda i giorni.
- Se non sei sicuro di avere l'ultimo valore, ripeti la ricerca con ordine «recenti»: stessi posti, i più nuovi per primi. Un posto più nuovo che parla d'altro non conta.${today ? `\n- Oggi è il ${today}.` : ""}

${answer} Se hai letto anche fonti superate, aggiungi dopo una riga che comincia con «SUPERATE:» con quelle fonti, copiate identiche; non metterle fra le FONTI.`;
}

/** What the two tools give back to a model. Keys in Italian: they are read by the model. */
export function koalaMemoryToolbox(
  deps: KoalaMemorySearchDeps,
  actor: KoalaMemoryActor,
  options: {
    time?: KoalaMemoryTimeMode;
    onSearch?: (result: KoalaMemorySearchResult) => void;
    /**
     * Every source the model has read whole, with the text it read: the opened one and, in the
     * product mode, its short neighbours.
     */
    onRead?: (source: KoalaMemorySource, text: string) => void;
  } = {},
) {
  const time = options.time ?? "dopo";
  return {
    async cerca(args: Record<string, unknown>) {
      const deposit = KOALA_MEMORY_DEPOSITS.find((name) => name === args.deposito);
      const result = await koalaSearchMemory(deps, actor, {
        query: text(args.domanda),
        ...(deposit ? { deposit } : {}),
        ...(isDay(args.dal) ? { from: isDay(args.dal) } : {}),
        ...(isDay(args.al) ? { to: isDay(args.al) } : {}),
        ...(time === "dopo" && args.ordine === "recenti" ? { order: "recenti" as const } : {}),
      });
      options.onSearch?.(result);
      return {
        trovati: result.sources.map((source) => ({
          fonte: source.key,
          deposito: source.deposit,
          titolo: source.title,
          chi: source.who,
          giorno: day(source.when),
          frammento: source.snippet,
          ...(time === "dopo" && source.later ? { messaggi_dopo_nella_chat: source.later } : {}),
        })),
        ...(result.mode === "parole"
          ? { nota: "Ricerca solo per parole: prova anche sinonimi." }
          : {}),
      };
    },
    async apri(args: Record<string, unknown>) {
      const key = text(args.fonte).trim();
      const opened = await koalaOpenMemorySource(
        deps,
        actor,
        key,
        // As the measure of 23/11 ran: two short neighbours on each side.
        time === "dopo" ? {} : { after: 2, neighbourChars: 240 },
      );
      if (!opened) return { errore: "Fonte sconosciuta: copia il valore di «fonte» identico." };
      const { text: whole, before, after, moreAfter, ...source } = opened;
      options.onRead?.(source, whole);
      const near = (list: NonNullable<typeof before>) =>
        list.map((other) => {
          // In the product mode a neighbour shown whole has been read: it can be cited.
          if (time === "dopo" && other.whole) options.onRead?.(other.source, other.text);
          return {
            fonte: other.source.key,
            chi: other.source.who,
            giorno: day(other.source.when),
            ...(time === "dopo"
              ? { testo: other.text, ...(other.whole ? {} : { tagliato: true }) }
              : { inizio: other.text }),
          };
        });
      return {
        fonte: source.key,
        deposito: source.deposit,
        titolo: source.title,
        chi: source.who,
        giorno: day(source.when),
        testo: whole,
        ...(before ? { messaggi_prima: near(before) } : {}),
        ...(after ? { messaggi_dopo: near(after) } : {}),
        ...(time === "dopo" && moreAfter ? { altri_messaggi_dopo: moreAfter } : {}),
      };
    },
  };
}

export type KoalaMemoryAnswer = {
  /** The answer as the person reads it: without the lines of the sources. */
  answer: string;
  /** The model's whole last message, as it wrote it. */
  raw: string;
  /** No source proves it: «Non ne abbiamo parlato.» */
  notFound: boolean;
  /** Opened places the answer names, in the order it names them, at most five. */
  sources: KoalaMemorySource[];
  /** Opened places the answer names as replaced by a newer one. */
  superseded: KoalaMemorySource[];
  opened: string[];
  /** What the agent read of each place it names (sources and replaced ones), by key. */
  texts: Record<string, string>;
  searches: string[];
  /** `parole` when a search of this answer could not use the fingerprint service. */
  mode: "significato" | "parole";
  requests: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  reasoningTokens: number;
  ms: number;
  outOfSteps: boolean;
  error?: string;
};

// The line of the sources, also when the model dresses it («**FONTI:**», «- FONTI:»).
const LINE = /^[\s>*_#-]*(FONTI|SUPERATE)[\s*_]*:[\s*_]*(.*)$/i;

/** Splits the model's last message into what the person reads and the keys it names. */
export function koalaMemoryReadAnswer(raw: string, opened: readonly string[]) {
  const kept: string[] = [];
  let replaced = "";
  let cited = "";
  for (const line of raw.split("\n")) {
    const match = LINE.exec(line);
    if (!match) kept.push(line);
    else if (match[1]!.toUpperCase() === "SUPERATE") replaced += ` ${match[2]}`;
    else cited += ` ${match[2]}`;
  }
  const body = kept.join("\n").trim();
  const named = (where: string) =>
    opened
      .map((key) => ({ key, at: where.indexOf(key) }))
      .filter((found) => found.at >= 0)
      .sort((a, b) => a.at - b.at)
      .map((found) => found.key);
  const superseded = named(replaced);
  // A place named in the answer or on the line of the sources, and not as replaced.
  const sources = named(`${body}\n${cited}`).filter((key) => !superseded.includes(key));
  return { body, sources, superseded };
}

/** One question: one turn of the runtime with the two tools, stopped at the last step. */
export async function koalaAskMemory(
  deps: KoalaMemorySearchDeps & { runtime: AgentRuntime; model: AgentRunRequest["model"] },
  actor: KoalaMemoryActor,
  question: string,
  options: {
    time?: KoalaMemoryTimeMode;
    today?: string;
    signal?: AbortSignal;
    timeoutMs?: number;
  } = {},
): Promise<KoalaMemoryAnswer> {
  const time = options.time ?? "dopo";
  const id = randomUUID();
  const opened = new Map<string, KoalaMemorySource>();
  const texts = new Map<string, string>();
  const searches: string[] = [];
  let mode: "significato" | "parole" = "significato";
  const toolbox = koalaMemoryToolbox(deps, actor, {
    time,
    onSearch: (result) => {
      if (result.mode === "parole") mode = "parole";
    },
    onRead: (source, read) => {
      if (!opened.has(source.key)) opened.set(source.key, source);
      // The opened place wins over the same place seen as a neighbour of another.
      if (!texts.has(source.key) || read.length > (texts.get(source.key)?.length ?? 0))
        texts.set(source.key, read);
    },
  });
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
  let outOfSteps = false;
  let calls = 0;
  let error: string | undefined;
  const started = performance.now();
  try {
    for await (const event of deps.runtime.run(
      {
        botId: id,
        threadId: id,
        runId: id,
        instructions: koalaMemoryAskInstructions(time, options.today),
        prompt: question.slice(0, 2_000),
        gatewayPurpose: KOALA_MEMORY_ASK_PURPOSE,
        history: [],
        tools: koalaMemoryTools(time),
        model: deps.model,
        onUsage,
        executeTool: async (name, args) => {
          // Seven uses of a tool, then the eighth response must be the answer: an eighth use
          // stops the question, so the model is never asked a ninth time.
          calls++;
          if (calls > KOALA_MEMORY_ASK_STEPS - 1) {
            outOfSteps = true;
            controller.abort();
            return { errore: "Passi finiti." };
          }
          const last =
            calls === KOALA_MEMORY_ASK_STEPS - 1
              ? {
                  avviso:
                    "Questo era l'ultimo strumento: adesso rispondi con quello che hai aperto.",
                }
              : {};
          if (name === "cerca_memoria") {
            searches.push(text(args.domanda));
            return { ...(await toolbox.cerca(args)), ...last };
          }
          if (name === "apri_fonte") return { ...(await toolbox.apri(args)), ...last };
          return { errore: `Strumento sconosciuto: ${name}.`, ...last };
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
      // Stopped (steps, time, the caller): nothing more is read, whatever the runtime still sends.
      if (controller.signal.aborted) break;
      if (event.type === "usage" && !event.accounted) await onUsage(event);
      if (event.type === "turn") raw = "";
      if (event.type === "text") raw += event.text;
      if (event.type === "done" && event.text && !raw) raw = event.text;
      // Belt and braces: never more responses than the steps.
      if (usage.requests > KOALA_MEMORY_ASK_STEPS) controller.abort();
    }
  } catch (caught) {
    // Stopped for the steps: not an error, the question simply has no answer.
    if (!outOfSteps) error = caught instanceof Error ? caught.message : String(caught);
  } finally {
    clearTimeout(deadline);
    options.signal?.removeEventListener("abort", stop);
    await deps.runtime.abort(id);
  }
  if (timedOut) error = "Tempo scaduto: la domanda è stata fermata.";
  // A question stopped for the steps has no answer: what the model had begun to write is dropped.
  if (outOfSteps && controller.signal.aborted) raw = "";
  const read = koalaMemoryReadAnswer(raw.trim(), [...opened.keys()]);
  const pick = (keys: readonly string[]) => keys.flatMap((key) => opened.get(key) ?? []);
  const sources = pick(read.sources).slice(0, KOALA_MEMORY_ASK_SOURCES);
  return {
    answer: sources.length ? read.body : KOALA_MEMORY_NOT_FOUND,
    raw: raw.trim(),
    notFound: !sources.length,
    sources,
    superseded: pick(read.superseded),
    opened: [...opened.keys()],
    texts: Object.fromEntries(
      [...read.sources, ...read.superseded].flatMap((key) =>
        texts.has(key) ? [[key, texts.get(key)!] as const] : [],
      ),
    ),
    searches,
    mode,
    ...usage,
    ms: Math.round(performance.now() - started),
    outOfSteps,
    ...(error ? { error } : {}),
  };
}
