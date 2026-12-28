import { createRouterClient } from "@orpc/server";
import type { Actor } from "@secondfire/contracts";
import { afterEach, expect, it, vi } from "vitest";
import type { RouterDeps } from "../router.js";
import { createRouter } from "../router.js";

const actor: Actor = {
  userId: "user-1",
  spaceId: "space-1",
  email: "meetings@example.test",
  isDeploymentOwner: false,
};

afterEach(() => vi.unstubAllEnvs());

it("blocks meeting answers after the shared transcript is classified Riservato", async () => {
  vi.stubEnv("KOALA_PILOT", "1");
  let restricted = false;
  const query = vi.fn(async () => [{ restricted }]);
  const turns = [{ speaker: "Agent", text: "Sample discussion." }];
  const meetingAnswers = vi.fn(async () => "Sample answer.");
  const client = createRouterClient(
    createRouter({
      prisma: { space: { findUnique: async () => null }, $queryRaw: query },
      meetings: { transcript: async () => ({ turns, botId: "bot-1", artifactAvailable: true }) },
      meetingAnswers,
    } as unknown as RouterDeps),
    { context: { actor } },
  );
  const input = { id: "meeting-1", question: "What was discussed?" };
  await expect(client.meetings.ask(input)).resolves.toEqual({ answer: "Sample answer." });
  expect(query).toHaveBeenCalledWith(expect.anything(), input.id, actor.spaceId, actor.userId);

  restricted = true;
  await expect(client.meetings.ask(input)).rejects.toMatchObject({
    kind: "FORBIDDEN",
    code: "KOALA_PERMISSION_REFUSED",
  });
  expect(meetingAnswers).toHaveBeenCalledTimes(1);

  vi.stubEnv("KOALA_PILOT", "0");
  await expect(client.meetings.ask(input)).resolves.toEqual({ answer: "Sample answer." });
  expect(query).toHaveBeenCalledTimes(2);
});
