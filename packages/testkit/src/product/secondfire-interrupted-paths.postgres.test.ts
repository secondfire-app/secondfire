import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AgentRuntime } from "@secondfire/adapter-kit";
import { PiAgentRuntime } from "@secondfire/adapters";
import { EARLIER_ACTIONS_UNDELIVERED_ERROR } from "@secondfire/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelEmulatorStep } from "../model-emulator.js";
import {
  done,
  listed,
  listedIn,
  NOTE,
  OTHER,
  REWORDED,
  sent,
  startInterruptedTurns,
  WRITE,
  writes,
} from "./secondfire-interrupted-turns.test-support.js";

const FAKE = fileURLToPath(new URL("./secondfire-fake-clis.test-support.mjs", import.meta.url));
type Turns = Awaited<ReturnType<typeof startInterruptedTurns>>;
type Bot = Parameters<Parameters<Turns["withBot"]>[2]>[0];
type Step = { write: object } | { fail: true } | { text: true };

const CLIS = [
  { name: "Claude Code", command: "claude", id: "claude-code", model: "claude-sonnet-5" },
  { name: "OpenCode", command: "opencode", id: "opencode-cli", prefix: "rakazo_" },
  { name: "Antigravity", command: "agy", id: "antigravity-cli", prefix: "rakazo_" },
  { name: "Kimi Code", command: "kimi", id: "kimi-code-cli", prefix: "mcp__rakazo__" },
];

/** The model asks the person something, so the turn is saved in Secondfire's own transcript. */
const asks: ModelEmulatorStep = {
  expect() {},
  response: {
    type: "tools",
    calls: [
      { id: "question", name: "ask_user", arguments: { question: "Now?", options: ["Yes", "No"] } },
    ],
  },
};

describe.skipIf(
  !process.env.DATABASE_URL || process.env.VERIFY_DATABASE !== "1" || process.platform === "win32",
)("every way to take up a turn that restarted (PostgreSQL)", () => {
  let turns: Turns | undefined;
  let dir = "";
  afterEach(async () => {
    await turns?.stop();
    turns = undefined;
    if (dir) rmSync(dir, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  /** An app whose deployment model is this CLI, which answers with these steps. */
  async function onCli(cli: (typeof CLIS)[number], steps: Step[]) {
    dir = mkdtempSync(path.join(tmpdir(), "secondfire-fake-clis-"));
    const script = path.join(dir, "steps.json");
    const recorded = path.join(dir, "recorded.jsonl");
    writeFileSync(script, JSON.stringify(steps));
    writeFileSync(
      path.join(dir, cli.command),
      `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" ${cli.prefix ?? "claude"} "${script}" "${recorded}" "$@"\n`,
    );
    chmodSync(path.join(dir, cli.command), 0o755);
    vi.stubEnv("PATH", `${dir}${path.delimiter}${process.env.PATH ?? ""}`);
    vi.stubEnv("HOME", dir);
    vi.stubEnv("CLAUDE_CONFIG_DIR", dir);
    vi.stubEnv("PI_DEFAULT_PROVIDER", cli.id);
    vi.stubEnv("PI_DEFAULT_MODEL", cli.model ?? "fake/large");
    vi.stubEnv("PI_DEFAULT_CREDENTIALS", "host");
    turns = await startInterruptedTurns();
    // A signed-in CLI serves one person, and every test signs up its own.
    await turns.db.user.updateMany({ data: { deactivatedAt: new Date() } });
    return {
      turns,
      /** What the model behind the CLI was asked, one entry per request. */
      asked: () =>
        (existsSync(recorded) ? readFileSync(recorded, "utf8").trim().split("\n") : [])
          .map((line) => JSON.parse(line) as { asked?: string[] })
          .flatMap(({ asked }) => (asked ? [asked] : [])),
      /** The person's bot now runs on the CLI, with their own model as the backup if any. */
      moveTo: async (bot: Bot, backups: object[] = []) => {
        await bot.rpc("models/setRole", { role: "main", primary: null, backups });
        await turns!.db.bot.update({
          where: { id: bot.id },
          data: { modelProvider: null, modelId: null, modelCredentialId: null },
        });
      },
    };
  }

  /** Pauses on the first model, acts and dies in another attempt, and continues as `next` says. */
  async function resume(bot: Bot, next: () => Promise<unknown>) {
    const runId = await bot.send("Remind them about the invoice");
    const question = await bot.card(runId);
    await bot.record(runId, [sent]);
    await next();
    await bot.answer(runId, question.id, "choice-1");
    return runId;
  }

  it.each(CLIS)("$name reads the list and works when the turn starts again", async (cli) => {
    const { turns, asked, moveTo } = await onCli(cli, [{ write: OTHER }, { text: true }]);
    await turns.withBot("never", [], async (bot) => {
      await moveTo(bot);
      await bot.status(await bot.restart([sent]), "completed");
      expect(listedIn(asked()[0]!)).toMatchObject([{ tool: WRITE, arguments: NOTE }]);
      expect(bot.sent()).toMatchObject([OTHER]);
    });
  });

  it.each(CLIS)("$name reads the list and works when it takes up a saved turn", async (cli) => {
    const { turns, asked, moveTo } = await onCli(cli, [{ write: REWORDED }, { text: true }]);
    await turns.withBot("never", [asks], async (bot) => {
      const runId = await resume(bot, () => moveTo(bot));
      await bot.status(runId, "completed");
      expect(listedIn(asked()[0]!)).toMatchObject([{ tool: WRITE, arguments: NOTE }]);
      // It decided with the list in front of it, so its own send goes through, once.
      expect(bot.sent()).toMatchObject([REWORDED]);
    });
  });

  it("the backup model reads the list when an agent CLI fails on a saved turn", async () => {
    const { turns, moveTo } = await onCli(CLIS[1]!, [{ fail: true }]);
    const steps: ModelEmulatorStep[] = [
      asks,
      {
        expect: (request) =>
          expect(listed(request)).toMatchObject([{ tool: WRITE, arguments: NOTE }]),
        response: writes(REWORDED),
      },
      done,
    ];
    await turns.withBot("never", steps, async (bot) => {
      // The picker stays on for a direct chat and then does not take a backup.
      // Only this person is changed, so another test on the same database keeps its own choice.
      await turns!.db.user.update({
        where: { id: bot.userId },
        data: { composerModelPicker: false },
      });
      const { modelProvider: provider, modelId } = bot.modelChoice;
      const runId = await resume(bot, () => moveTo(bot, [{ provider, modelId }]));
      await bot.status(runId, "completed");
      expect(bot.sent()).toMatchObject([REWORDED]);
    });
  });

  it("stops with a reason when nothing would show the model the list", async () => {
    let calls = 0;
    // Takes up a saved turn without its transcript, as a runtime added later might.
    const pi = new PiAgentRuntime();
    const forgetful: AgentRuntime = {
      describe: () => pi.describe(),
      abort: (runId) => pi.abort(runId),
      async *run(request, context) {
        if (!request.turnCheckpoint) {
          yield* pi.run(request, context);
          return;
        }
        while (!context?.signal?.aborted && calls < 5) {
          calls += 1;
          await request.executeTool!("destination.write", REWORDED, `call-${calls}`).catch(
            () => {},
          );
        }
        yield { type: "text", text: "I could not do it." };
        yield { type: "done" };
      },
    };
    turns = await startInterruptedTurns({ runtime: forgetful });
    await turns.withBot("never", [asks], async (bot) => {
      const runId = await resume(bot, async () => {});
      await bot.status(runId, "failed");
      const run = await turns!.db.run.findUniqueOrThrow({ where: { id: runId } });
      expect(run.error).toBe(EARLIER_ACTIONS_UNDELIVERED_ERROR);
      expect(calls).toBe(1);
      expect(bot.sent()).toEqual([]);
    });
  });
});
