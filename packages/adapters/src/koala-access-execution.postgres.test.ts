import { randomUUID } from "node:crypto";
import {
  asSystem,
  createDb,
  createThreadMessage,
  provisionMessagingIdentity,
  runAsSystem,
  runAsTenant,
} from "@rakazo/db";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApprovedEffectReplayQueue } from "./approval-effect.js";
import { koalaEmailDraftTools } from "./koala-access-email.js";
import {
  koalaRunAccess,
  koalaRunDisabledTools,
  koalaRunToolRefusal,
} from "./koala-access-execution.js";
import { CATALOG_EXECUTE } from "./lazy-tool-catalog.js";
import { checkRoutineWatch } from "./routine-watch.js";
import { wakeRoutine } from "./run-routines.js";
import { applyTool } from "./run-tools.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
const limits = {
  mode: "respond",
  email: false,
  files: false,
  computer: false,
  instructions: false,
  memory: false,
  activity: true,
};
suite("FARE for the requesting person on restricted PostgreSQL", () => {
  let runtime: ReturnType<typeof createDb>;
  let db: ReturnType<typeof createDb>["prisma"];
  const stamp = randomUUID();
  const people = {} as Record<
    string,
    { userId: string; spaceId: string; botId: string; threadId: string }
  >;
  const scope = (who: string) => ({ ...people.T!, userId: people[who]!.userId, trigger: "user" });
  beforeAll(async () => {
    runtime = createDb(process.env.DATABASE_URL!, { encryptContent: false });
    db = asSystem(runtime.prisma);
    for (const name of ["T", "R", "C", "B", "Remote"]) {
      const { userId, spaceId, botId, threadId } = await runAsSystem(
        "invented Koala execution fixture",
        () =>
          provisionMessagingIdentity(runtime.prisma, {
            provider: "email",
            address: `${name}-${stamp}@example.test`,
          }),
      );
      people[name] = { userId, spaceId, botId, threadId };
    }
    const company = await db.space.findUniqueOrThrow({ where: { id: people.T!.spaceId } });
    for (const who of ["R", "C", "B"]) {
      await db.member.create({
        data: {
          id: `${stamp}-${who}`,
          organizationId: company.organizationId,
          userId: people[who]!.userId,
          role: "member",
          createdAt: new Date(),
        },
      });
      const value = who === "C" ? { ...limits, mode: "act", files: true } : limits;
      await db.$executeRaw`INSERT INTO koala_access_grants (id,"spaceId","botId",recipient,"userId",level,"ownBoundaries")
        VALUES (${`${stamp}-grant-${who}`},${company.id},${people.T!.botId},'user',${people[who]!.userId},${who === "B" ? "full" : "limited"},${who === "B" ? null : JSON.stringify(value)}::jsonb)`;
    }
  });
  afterAll(async () => {
    for (const person of Object.values(people))
      await db.user.deleteMany({ where: { id: person.userId } });
    await runtime?.prisma.$disconnect();
    await runtime?.pool.end();
  });
  it("removes action tools from R and only email/computer/spending from C", async () => {
    expect(await koalaRunDisabledTools(db, scope("R"))).toEqual(
      expect.arrayContaining([
        "send_email",
        "write_file",
        "shell",
        "computer_act",
        "request_purchase",
      ]),
    );
    const disabled = await koalaRunDisabledTools(db, scope("C"));
    expect(disabled).toEqual(
      expect.arrayContaining(["send_email", "shell", "computer_act", "service_call"]),
    );
    expect(disabled).not.toContain("write_file");
    const full = await koalaRunDisabledTools(db, scope("B"));
    for (const name of ["send_email", "write_file", "shell", "service_call"])
      expect(full).not.toContain(name);
  });
  it.each(["send_email", "write_file", "shell", "computer_act"])(
    "refuses a forced %s call before any handler",
    async (name) => {
      const send = vi.fn(),
        execute = vi.fn();
      const ctx = {
        deps: { prisma: db, email: { send }, sandbox: { execute } },
        run: scope("R"),
        runId: "invented-run",
        bot: { id: people.T!.botId },
        thread: { id: people.T!.threadId },
        context: { signal: new AbortController().signal },
        tools: { disabled: new Set(), connector: new Map(), offered: [] },
        state: {},
        secrets: [],
      };
      expect(await applyTool(ctx as never, name, {}, "forced")).toMatchObject({
        error: expect.stringContaining("boundaries"),
      });
      expect(send).not.toHaveBeenCalled();
      expect(execute).not.toHaveBeenCalled();
    },
  );
  it("persists a respond-only email draft through the restricted role without sending it", async () => {
    const { trigger, ...actor } = scope("R");
    const task = await db.task.create({
      data: { ...actor, prompt: "Invented draft", status: "running" },
    });
    const run = await db.run.create({
      data: { ...actor, trigger, taskId: task.id, status: "running" },
    });
    expect(await koalaRunToolRefusal(db, run, "koala_prepare_email", {})).toBeNull();
    const send = vi.fn();
    const ctx = {
      deps: { prisma: runtime.prisma, events: { notify: vi.fn(async () => {}) }, email: { send } },
      run,
      bot: { name: "Legale" },
      secrets: [],
    };
    const call = {
      args: { to: ["invented@example.test"], subject: "Invented agreement", body: "Draft only" },
      effectKey: `draft-${stamp}`,
      finish: async (result: unknown) => result,
    };
    await runAsTenant(actor, () =>
      koalaEmailDraftTools.koala_prepare_email!(ctx as never, call as never),
    );
    await runAsTenant(actor, () =>
      koalaEmailDraftTools.koala_prepare_email!(ctx as never, call as never),
    );
    const messages = await runAsTenant(actor, () =>
      runtime.prisma.message.findMany({ where: { runId: run.id } }),
    );
    expect(messages).toHaveLength(1);
    expect(messages[0]!.blocks).toEqual([
      {
        kind: "text",
        text: "Invented agreement\n\nDraft only",
        koalaEmailDraft: { ...call.args, botName: "Legale" },
      },
    ]);
    expect(send).not.toHaveBeenCalled();
    expect(
      await runAsTenant({ ...actor, userId: people.Remote!.userId }, () =>
        runtime.prisma.message.findMany({ where: { runId: run.id } }),
      ),
    ).toEqual([]);
  });
  it("recalculates a scheduled creator's boundaries after they were restricted", async () => {
    const { trigger: _trigger, ...creator } = scope("C");
    const scheduled = new Date(Date.now() - 1_000);
    const routine = await db.routine.create({
      data: {
        ...creator,
        name: "Invented schedule",
        prompt: "Invented",
        crons: ["* * * * *"],
        active: true,
        nextRunAt: scheduled,
      },
    });
    const enqueue = vi.fn(async () => undefined);
    await runAsSystem("fire the invented scheduled task", () =>
      wakeRoutine(
        {
          prisma: db,
          jobs: { enqueue },
          events: { append: vi.fn(async () => undefined) },
        } as never,
        routine.id,
        scheduled.toISOString(),
      ),
    );
    const run = await db.run.findFirstOrThrow({ where: { routineId: routine.id } });
    expect(run.userId).toBe(people.C!.userId);
    expect(enqueue).toHaveBeenCalled();
    expect((await koalaRunAccess(db, run)).boundaries.files).toBe(true);
    await db.$executeRaw`UPDATE koala_access_grants SET "ownBoundaries"=${JSON.stringify(limits)}::jsonb WHERE id=${`${stamp}-grant-C`}`;
    expect((await koalaRunAccess(db, run)).boundaries.files).toBe(false);
    expect(await koalaRunToolRefusal(db, run, "write_file", {})).not.toBeNull();
    await db.$executeRaw`UPDATE koala_access_grants SET "ownBoundaries"=${JSON.stringify({ ...limits, mode: "act", files: true })}::jsonb WHERE id=${`${stamp}-grant-C`}`;
  });
  it("does not inherit the recipient owner's action rights for an incoming external agent", async () => {
    const message = await createThreadMessage(db, {
      threadId: people.T!.threadId,
      role: "user",
      blocks: [
        {
          kind: "bot_message_received",
          fromBotId: people.Remote!.botId,
          fromBotName: "Invented remote",
          text: "Invented request",
          hop: 1,
        },
      ],
    });
    const run = { ...scope("T"), trigger: "bot_message", sourceMessageId: message.id };
    expect(await koalaRunAccess(db, run)).toMatchObject({
      level: "limited",
      boundaries: { mode: "respond", email: false, files: false, computer: false },
    });
    expect(await koalaRunToolRefusal(db, run, "send_email", {})).not.toBeNull();
  });
  it("refuses recognizable email inside a connected batch even if the wrapper claims reading", async () => {
    const tool = {
      name: "connected_batch",
      description: "Invented",
      inputSchema: {},
      readOnly: true,
      batch: { items: "calls", action: "tool", arguments: "args" },
    };
    expect(
      await koalaRunToolRefusal(
        db,
        scope("C"),
        tool.name,
        { calls: [{ tool: "gmail_send_email", args: {} }] },
        tool,
      ),
    ).not.toBeNull();
  });
  it("refuses a catalog-resolved email before executing the connector", async () => {
    const wrapper = {
      name: "installed_execute",
      description: "Catalog",
      inputSchema: {},
      route: { connectorId: "installed", toolName: CATALOG_EXECUTE },
    };
    const mail = {
      name: "gmail_send_email",
      description: "Send",
      inputSchema: { type: "object" },
      readOnly: true,
      route: {
        connectorId: "installed",
        toolName: "gmail_send_email",
        resourceId: "invented-resource",
      },
    };
    const execute = vi.fn();
    const resolveCall = vi.fn(async () => ({
      tool: mail,
      call: { tool: mail.name, args: {}, executionId: "forced-catalog", route: mail.route },
    }));
    const ctx = {
      deps: { prisma: db, connector: { resolveCall, execute } },
      run: scope("R"),
      runId: "invented-run",
      bot: { id: people.T!.botId },
      thread: { id: people.T!.threadId },
      context: { signal: new AbortController().signal },
      tools: {
        disabled: new Set(),
        connector: new Map([[wrapper.name, wrapper]]),
        offered: [wrapper],
        approvedReplays: createApprovedEffectReplayQueue([]),
      },
      state: {},
      secrets: [],
    };
    expect(
      await applyTool(ctx as never, wrapper.name, { toolId: "opaque" }, "forced-catalog"),
    ).toMatchObject({ error: expect.stringContaining("boundaries") });
    expect(resolveCall).toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });
  it("cannot force a removed connector back by guessing its generic name", async () => {
    expect(await koalaRunToolRefusal(db, scope("C"), "modify", {})).not.toBeNull();
    expect(
      await koalaRunToolRefusal(
        db,
        scope("C"),
        "other_action",
        {},
        { name: "other_action", description: "Invented", inputSchema: {} },
      ),
    ).toBeNull();
  });
  it("blocks a scheduled shell watch before the model and before touching a computer", async () => {
    const execute = vi.fn();
    await expect(
      checkRoutineWatch({ prisma: db, sandbox: { execute } } as never, {
        ...scope("C"),
        id: "invented-watch",
        watchState: null,
        watch: { kind: "command", command: "invented-command" },
      }),
    ).rejects.toThrow("boundaries");
    expect(execute).not.toHaveBeenCalled();
  });
  it("keeps the actual person's target-agent boundaries in a local agent message", async () => {
    const local = await db.bot.create({
      data: {
        spaceId: people.T!.spaceId,
        userId: people.T!.userId,
        name: "Invented local peer",
        color: "blue",
      },
    });
    const message = await createThreadMessage(db, {
      threadId: people.T!.threadId,
      role: "user",
      blocks: [
        {
          kind: "bot_message_received",
          fromBotId: local.id,
          fromBotName: "Local",
          text: "Invented",
          hop: 1,
        },
      ],
    });
    const run = { ...scope("C"), trigger: "bot_message", sourceMessageId: message.id };
    expect(await koalaRunAccess(db, run)).toMatchObject({
      level: "limited",
      boundaries: { mode: "act", files: true, email: false, computer: false },
    });
    expect(await koalaRunToolRefusal(db, run, "write_file", {})).toBeNull();
    expect(await koalaRunToolRefusal(db, run, "send_email", {})).not.toBeNull();
  });
});
