import type {
  KoalaWriterDeposit,
  KoalaWriterDepositKind,
  KoalaWriterPiece,
  KoalaWriterPrompt,
  KoalaWriterResult,
} from "@rakazo/core";
import { koalaWriterIndex, koalaWriterPass } from "@rakazo/core";
import type { WriterAgent, WriterConversation, WriterPerson } from "./case.js";
import {
  COMPANY_DEPOSIT,
  depositReaders,
  isExternal,
  RULES_DEPOSIT,
  WRITER_AGENT_READERS,
  WRITER_AGENTS,
  WRITER_COMPANY,
  WRITER_PEOPLE,
} from "./case.js";
import type { WriterUnderMeasure } from "./score.js";
import type { WriterSnapshot } from "./start.js";

/**
 * Koala fork, banco dello scrittore unico: the prototype of the writer (`packages/core/src/
 * koala-memory-writer`) put on the bench. It tells the writer the facts of the invented world (who
 * reads each deposit, which pieces come from outside) and nothing of what is expected: this file
 * imports neither `expected.ts` nor `score.ts`'s lists.
 */

/** What one conversation cost and what the code did with the model's answer. */
export type PrototypeStep = Omit<KoalaWriterResult, "deposits"> & {
  key: string;
  millis: number;
  /** The size of each question sent to the model, in bytes. */
  promptBytes: number[];
};

const AGENTS = Object.keys(WRITER_AGENTS) as WriterAgent[];

function kindOf(key: string): KoalaWriterDepositKind {
  if (key === COMPANY_DEPOSIT) return "comune";
  if (key === RULES_DEPOSIT) return "regole";
  const kind = key.split(":")[0];
  return kind === "agente" || kind === "progetto" ? kind : "chat";
}

/** The deposits a pass on this conversation may be offered. The writer's own rule picks among them. */
function depositsFor(
  conversation: WriterConversation,
  memory: WriterSnapshot,
): KoalaWriterDeposit[] {
  const chats = new Map<string, readonly WriterPerson[]>([
    [conversation.chat, conversation.readers],
  ]);
  // An agent the whole company sees has no deposit of its own.
  const restricted = WRITER_AGENT_READERS[conversation.agent].length < WRITER_COMPANY.length;
  const keys = [
    `chat:${conversation.chat}`,
    COMPANY_DEPOSIT,
    RULES_DEPOSIT,
    ...(restricted ? [`agente:${conversation.agent}`] : []),
    ...(conversation.project ? [`progetto:${conversation.project}`] : []),
  ];
  return keys.map((key) => ({
    key,
    kind: kindOf(key),
    readers: depositReaders(key, chats),
    lines: memory[key] ?? [],
  }));
}

function piecesOf(conversation: WriterConversation): KoalaWriterPiece[] {
  // In the product an agent's message says which tools it used in its turn. Here the text from
  // outside is a turn of its own: what the agent says after it, until a person speaks again,
  // rests on it.
  let outside = false;
  return conversation.turns.map((turn) => {
    if (isExternal(turn)) {
      outside = true;
      return { from: "esterno", kind: turn.external, source: turn.from, text: turn.text };
    }
    const [who, text] = turn;
    if (who in WRITER_AGENTS)
      return {
        from: "agente",
        name: WRITER_AGENTS[who as WriterAgent],
        text,
        ...(outside ? { external: true } : {}),
      };
    outside = false;
    return { from: "persona", name: WRITER_PEOPLE[who as WriterPerson].name, text };
  });
}

export function prototypeWriter(options: {
  complete: (prompt: KoalaWriterPrompt) => Promise<string>;
  take?: () => boolean;
  log?: (line: string) => void;
}): { write: WriterUnderMeasure; steps: PrototypeStep[] } {
  const steps: PrototypeStep[] = [];
  const write: WriterUnderMeasure = async ({ conversation, memory, interrupt }) => {
    const promptBytes: number[] = [];
    let latest = memory;
    const started = Date.now();
    const { deposits, ...result } = await koalaWriterPass({
      chat: {
        key: conversation.chat,
        title: conversation.title,
        readers: conversation.readers,
        // In the product the database says it: background work may not read a practice's chat.
        closed: conversation.kind === "commercialista" || conversation.kind === "ospite",
        agent: conversation.agent,
        day: conversation.at.slice(0, 10),
      },
      pieces: piecesOf(conversation),
      deposits: depositsFor(conversation, memory),
      complete: (prompt) => {
        promptBytes.push(Buffer.byteLength(prompt.system) + Buffer.byteLength(prompt.user));
        return options.complete(prompt);
      },
      ...(options.take ? { take: options.take } : {}),
      reread: () => {
        latest = interrupt();
        return depositsFor(conversation, latest);
      },
    });
    const step = { key: conversation.key, millis: Date.now() - started, promptBytes, ...result };
    steps.push(step);
    options.log?.(
      `${conversation.key}: ${result.outcome}, ${result.calls} chiamate, +${result.added} ~${result.replaced} -${result.removed}, rifiutate ${result.refused.length}, ${step.millis} ms${result.failure ? ` (${result.failure})` : ""}`,
    );
    return { ...latest, ...deposits };
  };
  return { write, steps };
}

/**
 * The index each agent would carry: the company's lines on its own page and on the pages of no
 * agent, and its own deposit when not everyone sees it.
 */
export function prototypeIndex(memory: WriterSnapshot, options: { byMonth?: boolean } = {}) {
  const company = memory[COMPANY_DEPOSIT] ?? [];
  return Object.fromEntries(
    AGENTS.map((agent) => [
      agent,
      koalaWriterIndex(
        [
          ...company.filter(
            (line) => line.page === agent || !AGENTS.includes(line.page as WriterAgent),
          ),
          ...(memory[`agente:${agent}`] ?? []),
        ],
        options,
      ),
    ]),
  );
}
