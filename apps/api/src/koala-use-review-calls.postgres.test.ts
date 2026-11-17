import { createRouterClient } from "@orpc/server";
import { createThreadEvents, koalaUseOrigin, runAsSystem } from "@rakazo/db";
import { createKoalaUseFixture } from "@rakazo/db/koala-use-test-support";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  koalaUseSeedWakeSource,
  koalaUseSoloWakeProbe,
  koalaUseWakePromptProbe,
} from "../../../packages/adapters/src/koala-use-wake-prompt.test-support.js";
import type { RouterDeps } from "./router.js";
import { createRouter } from "./router.js";

const suite = process.env.VERIFY_DATABASE === "1" ? describe : describe.skip;
suite("Koala review: a private call retains the speaker's request", () => {
  let f: Awaited<ReturnType<typeof createKoalaUseFixture>>;
  beforeAll(async () => {
    f = await createKoalaUseFixture();
    await runAsSystem("seed a call with an image and reply context", () =>
      koalaUseSeedWakeSource(f.db, f.runs.M),
    );
  }, 120_000);
  afterAll(async () => {
    await f?.cleanup();
  });
  it("anchors call_end to the authenticated speaker's utterance", async () => {
    const run = f.runs.M;
    await f.owner.query('UPDATE threads SET "nextMessageSeq"=2 WHERE id=$1', [run.threadId]);
    await f.owner.query('UPDATE messages SET "clientNonce"=$1 WHERE id=$2', [
      "call:invented-call:utterance:1",
      run.sourceMessageId,
    ]);
    const api = createRouterClient(
      createRouter({
        prisma: f.db,
        events: createThreadEvents(f.db),
        jobs: { enqueue: async () => undefined },
        env: { phoneCallsEnabled: true, sandboxProvider: "fake" },
      } as unknown as RouterDeps),
      {
        context: {
          actor: {
            spaceId: run.spaceId,
            userId: run.userId,
            email: "m@example.test",
            isDeploymentOwner: false,
          },
          sessionId: "invented",
        },
      },
    );
    await api.threads.endCall({
      threadId: run.threadId,
      botId: run.botId,
      callId: "invented-call",
    });
    await runAsSystem("inspect private call wake", async () => {
      const wake = await f.db.run.findFirst({
        where: { threadId: run.threadId, trigger: "call_end" },
      });
      expect(wake).not.toBeNull();
      expect
        .soft(await koalaUseWakePromptProbe(f.db, wake!))
        .toEqual(await koalaUseWakePromptProbe(f.db, { ...wake!, sourceMessageId: null }));
      const solo = await koalaUseSoloWakeProbe(f.db, wake!);
      expect.soft(solo.current).toEqual(solo.original);
      expect(wake!.sourceMessageId).toBeNull();
      expect(await koalaUseOrigin(f.db, { ...run, runId: wake!.id })).toMatchObject({
        personal: true,
        chatScoped: true,
      });
    });
  });
});
