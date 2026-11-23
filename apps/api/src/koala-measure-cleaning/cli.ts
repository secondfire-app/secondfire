import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  contentKeyProviderFromEnv,
  createSecretStore,
  koalaGateway,
  koalaKeeperModelResolver,
  PiAgentRuntime,
  unwrapEnvFromKeyManager,
} from "@rakazo/adapters";
import type { KoalaCleaningPrompt } from "@rakazo/core";
import { KoalaKeeperBudget } from "@rakazo/core";
import { createDb } from "@rakazo/db";
import type { ExecutorDeps } from "../../../../packages/adapters/src/runs/executor/executor-deps.js";
import { resolveRunModel } from "../../../../packages/adapters/src/runs/turn/run-model.js";
import { COORDINATOR } from "./attesi.js";
import type { MeasureRun } from "./misura.js";
import { measureDocuments, measurePromptBytes, measureRun, measureSummary } from "./misura.js";

/**
 * Koala fork, misura della memoria pulita (23/11/2026).
 *
 *   tsx apps/api/src/koala-measure-cleaning/cli.ts --senza-modello
 *       only what the cleaning does with no model: identical lines. Calls nothing.
 *   tsx apps/api/src/koala-measure-cleaning/cli.ts --collaudo
 *       one call to the model with two lines that are not of the case: proves the wiring.
 *   tsx apps/api/src/koala-measure-cleaning/cli.ts --corsa <nome> [--tetto N] [--solo a,b]
 *       cleans the documents of the case with the connected model, at most N calls (default 40).
 *   tsx apps/api/src/koala-measure-cleaning/cli.ts --rifai <pulizia-nome.json>
 *       puts the answers the model gave in that run through today's code again. Calls nothing:
 *       it says what a change of the code's own checks does with the very same answers.
 *
 * With a model it runs inside an installation (the test copy), on the server side, like the
 * keeper does: the product's runtime, the model a person connected there (`KOALA_MISURA_PERSONA`,
 * her email), through Koala Gateway under the keeper's own purpose. It never signs in as her.
 * Results go to `KOALA_MISURA_OUT`. The case is invented.
 */
const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`Manca ${name}`);
  return value;
};
/** Read by name, like `need`: this command's settings are not settings of the API process. */
const optional = (name: string) => process.env[name];
const say = (line: string) => process.stdout.write(`${line}\n`);
const arg = (name: string) => {
  const at = process.argv.indexOf(name);
  return at === -1 ? undefined : (process.argv[at + 1] ?? "");
};

/** The keeper's own way to a model: the person's connection, the Gateway, no tools. */
async function liveModel() {
  const email = need("KOALA_MISURA_PERSONA").trim().toLowerCase();
  await unwrapEnvFromKeyManager();
  // The owner of the database: this command is the operator's, like the product's own CLIs.
  const db = createDb(need("DATABASE_MIGRATION_URL"), { keyProvider: contentKeyProviderFromEnv() });
  const close = async () => {
    await db.prisma.$disconnect();
    await db.pool.end();
  };
  try {
    const user = await db.prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (!user) throw new Error(`Nessun account ${email} in questa installazione.`);
    const member = await db.pool.query<{ spaceId: string }>(
      'select "spaceId" from space_members where "userId" = $1 order by "createdAt" limit 1',
      [user.id],
    );
    const spaceId = member.rows[0]?.spaceId;
    if (!spaceId) throw new Error(`${email} non ha uno spazio.`);
    const runtime = new PiAgentRuntime({ gateway: koalaGateway(db.prisma) });
    const scope = { userId: user.id, spaceId };
    // The model her own chats would use now, on her own connection.
    const connected = await resolveRunModel(
      {
        prisma: db.prisma,
        secretStore: createSecretStore(need("ENCRYPTION_KEY")),
        runtime,
        secrets: [],
      } as unknown as ExecutorDeps,
      scope,
    );
    const model = await koalaKeeperModelResolver({
      prisma: db.prisma,
      runtime,
      resolveConnectedModel: async () => connected,
      candidates: () => [{ provider: connected.provider, id: connected.id }],
    })(scope);
    if (!model) throw new Error("Nessun modello collegato da questa persona.");
    return { model, close };
  } catch (error) {
    await close();
    throw error;
  }
}

async function main() {
  const out = optional("KOALA_MISURA_OUT") ?? "misura-pulizia";
  await mkdir(out, { recursive: true });
  const today = new Date().toISOString().slice(0, 10);
  if (process.argv.includes("--collaudo")) {
    const live = await liveModel();
    try {
      const prompt: KoalaCleaningPrompt = {
        system:
          'Reply with JSON only: {"remove":[],"review":[]}. Nothing else. This is a wiring check.',
        user: JSON.stringify({ task: "tidy", lines: [{ n: 1, text: "Prova." }] }),
      };
      const started = Date.now();
      const reply = await live.model.complete(prompt, AbortSignal.timeout(120_000));
      say(
        `collaudo: ${live.model.provider}/${live.model.id}, ${Date.now() - started} ms, risposta ${JSON.stringify(reply.slice(0, 120))}`,
      );
    } finally {
      await live.close();
    }
    return;
  }
  const only = arg("--solo")?.split(",").filter(Boolean);
  const again = arg("--rifai");
  const recorded = again
    ? (JSON.parse(await readFile(again, "utf8")) as {
        name: string;
        model: string | null;
        runs: MeasureRun[];
      })
    : null;
  const documents = measureDocuments().filter((document) =>
    recorded
      ? recorded.runs.some((run) => run.key === document.key)
      : !only || only.includes(document.key),
  );
  const name = recorded ? `${recorded.name}-rifatta` : (arg("--corsa") ?? "senza-modello");
  const withModel = !recorded && process.argv.includes("--corsa");
  const live = withModel ? await liveModel() : null;
  const budget = new KoalaKeeperBudget(Number(arg("--tetto") ?? 40), Date.now() + 45 * 60_000);
  const started = Date.now();
  try {
    if (live)
      say(`modello: ${live.model.provider}/${live.model.id}, tetto ${budget.maxCalls} chiamate`);
    const runs: MeasureRun[] = [];
    if (recorded)
      // One document at a time, each with the answers the model gave for it, step by step.
      for (const document of documents) {
        const before = recorded.runs.find((run) => run.key === document.key)!;
        const answers = [...before.replies];
        const [run] = await measureRun([document], {
          // The day of the recorded run does not matter: no check of the code reads it.
          today,
          complete: async (prompt: KoalaCleaningPrompt) => {
            const step = (JSON.parse(prompt.user) as { task: string }).task;
            const at = answers.findIndex((answer) => answer.step === step);
            if (at === -1) throw new Error(`Nessuna risposta registrata per ${step}`);
            return answers.splice(at, 1)[0]!.reply;
          },
          log: say,
        });
        // The recorded answers number the lines as they were after the rewrite of that run.
        if (run!.rewritten !== before.rewritten || run!.incomplete)
          say(`${document.key}: NON CONFRONTABILE, le riscritture accettate sono cambiate`);
        runs.push({ ...run!, modelCalls: 0 });
      }
    else
      runs.push(
        ...(await measureRun(documents, {
          today,
          ...(live
            ? {
                complete: (prompt: KoalaCleaningPrompt) =>
                  live.model.complete(prompt, AbortSignal.timeout(180_000)),
              }
            : {}),
          take: () => budget.take(),
          log: say,
        })),
      );
    const summary = measureSummary(documents, runs);
    const contents = new Map(runs.map((run) => [run.key, run.content] as const));
    const none = new Map<string, string>();
    const agents = [...new Set(documents.flatMap((document) => document.agent ?? []))];
    // The archive of one agent: 6 KB of old notes that used to ride in every turn.
    const archive = `# Memoria precedente\n${"Appunto vecchio archiviato, superato da tempo e mai più letto.\n".repeat(96)}`;
    const prompt = agents.map((agent) => ({
      agent,
      before: measurePromptBytes(
        documents,
        none,
        agent,
        agent === COORDINATOR ? undefined : { content: archive, inPrompt: true },
      ),
      after: measurePromptBytes(
        documents,
        contents,
        agent,
        agent === COORDINATOR ? undefined : { content: archive, inPrompt: false },
      ),
    }));
    const result = {
      name,
      model: live ? `${live.model.provider}/${live.model.id}` : (recorded?.model ?? null),
      ...(recorded ? { replayOf: recorded.name } : {}),
      seconds: Math.round((Date.now() - started) / 100) / 10,
      summary,
      prompt,
      runs,
    };
    await writeFile(join(out, `pulizia-${name}.json`), `${JSON.stringify(result, null, 2)}\n`);
    say(
      JSON.stringify(
        {
          ...summary,
          promptBytes: prompt.map((row) => [row.agent, row.before.used, row.after.used]),
        },
        null,
        2,
      ),
    );
  } finally {
    await live?.close();
  }
}

main().catch((error) => {
  process.stderr.write(
    `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
  );
  process.exit(1);
});
