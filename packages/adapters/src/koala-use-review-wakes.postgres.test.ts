import type { Prisma } from "@rakazo/db";
import { koalaUseOrigin, runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { MarkdownMemoryStore } from "@rakazo/memory";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { pollCloudAgent } from "./cloud-agents/cloud-agent-poll.js";
import {
  koalaUseSeedWakeSource,
  koalaUseSoloWakeProbe,
  koalaUseWakePromptProbe,
} from "./koala-use-wake-prompt.test-support.js";
import { pollMediaVideo } from "./media/media-video-poll.js";
import { pollPurchase } from "./payments/purchase-poll.js";

// Only the remote video result is a double; polling, wake creation and isolation use PostgreSQL.
vi.mock("./media/media-generation-tools.js", () => ({
  MEDIA_JOB_KIND: "media_generation_job",
  generateMediaFromTool: async (input: {
    prisma: {
      $transaction: (fn: (tx: Prisma.TransactionClient) => Promise<void>) => Promise<void>;
    };
    onSettled: (tx: Prisma.TransactionClient, status: "completed") => Promise<void>;
  }) => {
    await input.prisma.$transaction((tx) => input.onSettled(tx, "completed"));
    return { status: "completed" };
  },
}));

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala review: derived wakes retain the original personal request", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  const worker = <T>(fn: () => Promise<T>) => runAsSystem("review derived personal wakes", fn);
  const jobs = { enqueue: vi.fn(async () => undefined) };
  const events = { notify: vi.fn(async () => undefined) };
  beforeAll(async () => {
    f = await createKoalaUseFixture();
    await worker(() => koalaUseSeedWakeSource(f.db, f.runs.M));
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
  });

  for (const trigger of ["media", "purchase", "cloud_agent"] as const) {
    it(`${trigger} can read and save private memory without giving it to N`, async () =>
      worker(async () => {
        const source = f.runs.M;
        const { spaceId, userId, botId, threadId } = source;
        const effect = await f.db.externalEffect.create({
          data: {
            spaceId,
            runId: source.id,
            kind: "media_generation_job",
            idempotencyKey: f.id(trigger),
            status: "media_pending",
            request: { tool: "generate_video", threadGeneration: 0 },
          },
        });
        if (trigger === "media") {
          await pollMediaVideo(
            {
              prisma: f.db,
              jobs,
              events,
              artifacts: {},
              mediaGeneration: { capabilities: { video: true } },
            } as never,
            { jobId: effect.id },
          );
        } else if (trigger === "purchase") {
          const purchase = await f.db.purchase.create({
            data: {
              spaceId,
              userId,
              botId,
              threadId,
              operationKey: f.id(trigger),
              threadGeneration: 0,
              provider: "invented",
              remoteId: "invented",
              merchantName: "Invented shop",
              merchantUrl: "https://example.test",
              amount: 1,
              currency: "eur",
              status: "expired",
              nextPollAt: new Date(),
            },
          });
          await pollPurchase(
            {
              prisma: f.db,
              jobs,
              paymentWallet: { describe: () => ({ id: "invented" }) },
            } as never,
            { purchaseId: purchase.id },
          );
        } else {
          const agent = await f.db.cloudAgent.create({
            data: {
              spaceId,
              userId,
              botId,
              threadId,
              operationKey: f.id(trigger),
              providerKey: "deployment",
              messageId: source.sourceMessageId,
              title: "Invented work",
              status: "finished",
              launchRequest: {},
            },
          });
          await pollCloudAgent(
            {
              prisma: f.db,
              jobs,
              events,
              cloudAgent: { key: "deployment", spaceId, provider: {} },
            } as never,
            { agentId: agent.id },
          );
        }
        const wake = await f.db.run.findFirst({ where: { threadId, trigger } });
        expect(wake, "the original requester need not own the agent").not.toBeNull();
        expect
          .soft(await koalaUseWakePromptProbe(f.db, wake!))
          .toEqual(await koalaUseWakePromptProbe(f.db, { ...wake!, sourceMessageId: null }));
        const solo = await koalaUseSoloWakeProbe(f.db, wake!);
        expect.soft(solo.current).toEqual(solo.original);
        expect(wake!.sourceMessageId).toBeNull();
        const context = {
          ...source,
          runId: wake!.id,
          operationId: wake!.id,
          traceId: wake!.id,
          signal: AbortSignal.timeout(20_000),
        };
        expect(await koalaUseOrigin(f.db, context)).toMatchObject({
          personal: true,
          chatScoped: true,
        });
        const memory = new MarkdownMemoryStore(f.db);
        const text = `Private result of ${trigger}`;
        await memory.commit({ scope: "bot", botId, path: `${trigger}.md`, content: text }, context);
        expect(JSON.stringify(await memory.read({ scope: "bot", botId }, context))).toContain(text);
        expect(
          JSON.stringify(
            await memory.read(
              { scope: "bot", botId },
              { ...context, ...f.runs.N, runId: f.runs.N.id },
            ),
          ),
        ).not.toContain(text);
      }));
  }
});
