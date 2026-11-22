import type { MeasureDeposit } from "./case/index.js";
import type { MeasureIndex, MeasureSearch } from "./search.js";

/**
 * Koala fork, misura della memoria: the arm «agente che cerca», prepared and off. A model makes
 * several searches and answers only with sources it has opened. Here are its one search tool,
 * the loop that holds it to that rule, and a scripted stand-in that proves the loop runs: no
 * real model is called in this part, and the stand-in's numbers do not count.
 */
export type MeasureToolHit = {
  /** The place, as `source|version|locator`: what `apri` takes. */
  fonte: string;
  deposito: MeasureDeposit;
  giorno: string | null;
  /** The first words of the place: enough to decide whether to open it. */
  frammento: string;
};

/** The one tool the agent gets over the whole memory. */
export type MeasureMemoryTool = {
  cerca(input: {
    domanda: string;
    deposito?: MeasureDeposit;
    /** Only places said from this day on, «2026-10-01». */
    dal?: string;
    al?: string;
  }): Promise<MeasureToolHit[]>;
  apri(fonte: string): Promise<{ fonte: string; giorno: string | null; testo: string } | null>;
  /** «Libro più ricerca»: the index of the sheets (path, title, description), read first. */
  indice(): Promise<Array<{ fonte: string; titolo: string; descrizione: string }>>;
};

const SNIPPET = 160;

export function measureMemoryTool(index: MeasureIndex, search: MeasureSearch): MeasureMemoryTool {
  return {
    cerca: async ({ domanda, deposito, dal, al }) =>
      (await search(domanda)).hits.flatMap((hit) => {
        const unit = index.units.get(hit.key)!;
        if (deposito && unit.deposit !== deposito) return [];
        if (dal && (!unit.day || unit.day < dal)) return [];
        if (al && (!unit.day || unit.day > al)) return [];
        return [
          {
            fonte: unit.key,
            deposito: unit.deposit,
            giorno: unit.day,
            frammento: unit.text.slice(0, SNIPPET),
          },
        ];
      }),
    apri: async (fonte) => {
      const unit = index.units.get(fonte);
      return unit ? { fonte, giorno: unit.day, testo: unit.text } : null;
    },
    indice: async () =>
      [...index.units.values()]
        .filter((unit) => unit.deposit === "foglio")
        .map((unit) => {
          const [titolo = "", descrizione = ""] = unit.text.split("\n");
          return { fonte: unit.key, titolo, descrizione };
        }),
  };
}

export type MeasureAgentStep =
  | { fa: "indice" }
  | { fa: "cerca"; domanda: string; deposito?: MeasureDeposit; dal?: string; al?: string }
  | { fa: "apri"; fonte: string }
  | { fa: "rispondi"; risposta: string; fonti: string[] };

/** What the agent has done so far, in order, with what each step gave back. */
export type MeasureAgentTurn = { step: MeasureAgentStep; result: unknown };

/** The model behind the agent: given the question and the steps so far, the next step. */
export type MeasureAgentModel = {
  name: string;
  next(question: string, turns: readonly MeasureAgentTurn[]): Promise<MeasureAgentStep>;
};

export const MEASURE_AGENT_STEPS = 8;

/**
 * The loop. The answer keeps only sources the agent opened with `apri`: a source it names
 * without having read it is dropped. Out of steps, it answers with nothing.
 */
export function measureAgentSearch(
  tool: MeasureMemoryTool,
  index: MeasureIndex,
  model: MeasureAgentModel,
  steps = MEASURE_AGENT_STEPS,
): MeasureSearch {
  return async (question) => {
    const turns: MeasureAgentTurn[] = [];
    const opened = new Set<string>();
    for (let count = 0; count < steps; count++) {
      const step = await model.next(question, turns);
      if (step.fa === "rispondi") {
        const cited = [...new Set(step.fonti)].filter((fonte) => opened.has(fonte));
        return {
          hits: cited.map((key, position) => ({
            key,
            ref: index.units.get(key)!.ref,
            score: 1 / (position + 1),
          })),
          confidence: cited.length ? 1 : 0,
          modelCalls: count + 1,
        };
      }
      const result =
        step.fa === "indice"
          ? await tool.indice()
          : step.fa === "cerca"
            ? await tool.cerca(step)
            : await tool.apri(step.fonte);
      if (step.fa === "apri" && result) opened.add(step.fonte);
      turns.push({ step, result });
    }
    return { hits: [], confidence: 0, modelCalls: steps };
  };
}

/**
 * A scripted stand-in for the model: it searches the question as it is, opens the first three
 * places and answers with them. With `book` it reads the index of the sheets first and also
 * opens the sheet whose title shares the most words with the question. It understands
 * nothing: it is here so that the loop, the tool and the rule on opened sources run.
 */
export function measureScriptedAgent(options: { book?: boolean } = {}): MeasureAgentModel {
  const words = (text: string) => new Set(text.toLowerCase().match(/\p{L}{4,}/gu) ?? []);
  return {
    name: options.book ? "copione: libro più ricerca" : "copione: una ricerca",
    next: async (question, turns) => {
      if (options.book && !turns.length) return { fa: "indice" };
      const searched = turns.find((turn) => turn.step.fa === "cerca");
      if (!searched) return { fa: "cerca", domanda: question };
      const wanted = (searched.result as MeasureToolHit[]).slice(0, 3).map((hit) => hit.fonte);
      const book = turns.find((turn) => turn.step.fa === "indice");
      if (book) {
        const asked = words(question);
        const best = (book.result as Awaited<ReturnType<MeasureMemoryTool["indice"]>>)
          .map((sheet) => ({
            fonte: sheet.fonte,
            shared: [...words(`${sheet.titolo} ${sheet.descrizione}`)].filter((word) =>
              asked.has(word),
            ).length,
          }))
          .sort((a, b) => b.shared - a.shared)[0];
        if (best?.shared && !wanted.includes(best.fonte)) wanted.unshift(best.fonte);
      }
      const opened = new Set(
        turns.flatMap((turn) => (turn.step.fa === "apri" ? [turn.step.fonte] : [])),
      );
      const next = wanted.find((fonte) => !opened.has(fonte));
      if (next) return { fa: "apri", fonte: next };
      return { fa: "rispondi", risposta: "", fonti: wanted };
    },
  };
}
