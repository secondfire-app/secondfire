import { call, implement } from "@orpc/server";
import { appContract } from "@rakazo/contracts";
import { withSecurityRequest } from "@rakazo/db";
import { expect, it, vi } from "vitest";
import { consultantRoutes } from "./routes/consultant.js";
import type { RouterContext } from "./routes/context.js";

it("throttles preview invitations by caller IP even when every token differs", async () => {
  const prisma = { consultantInvite: { findFirst: vi.fn(async () => null) } };
  const os = implement(appContract);
  const routes = consultantRoutes({ deps: { prisma }, os, authed: os } as unknown as RouterContext);
  const preview = (ip: string, n: number) =>
    withSecurityRequest({ ip }, () =>
      call(
        routes.consultant.previewInvite,
        { token: String(n).padStart(43, "a") },
        { context: { actor: null } },
      ),
    );
  for (let n = 0; n < 30; n++)
    await expect(preview("203.0.113.41", n)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await expect(preview("203.0.113.41", 30)).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
  await expect(preview("203.0.113.42", 31)).rejects.toMatchObject({ code: "NOT_FOUND" });
  expect(prisma.consultantInvite.findFirst).toHaveBeenCalledTimes(31);
});
