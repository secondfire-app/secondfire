import { randomUUID } from "node:crypto";
import { asSystem, createDb, runAsSystem } from "@secondfire/db";
import { expect, it } from "vitest";
import { resetAccountPassword } from "../cli/admin/account-password-reset.js";
import type { AccountStatusDeps } from "./account-status.js";
import { endDeactivatedAccess } from "./account-status.js";

it.skipIf(!process.env.VERIFY_DATABASE || !process.env.DATABASE_URL).each(["deactivate", "reset"])(
  "removes browser registrations during %s without configured push keys",
  async (action) => {
    const db = createDb(process.env.DATABASE_URL!);
    const prisma = asSystem(db.prisma);
    const id = randomUUID();
    try {
      await prisma.user.create({ data: { id, email: `${id}@example.invalid`, name: "Fixture" } });
      await prisma.session.create({
        data: { id, userId: id, token: id, expiresAt: new Date(Date.now() + 3600000) },
      });
      await prisma.$executeRaw`INSERT INTO pilot_web_push_devices(id,"userId","sessionId",ciphertext,revision) VALUES (${id},${id},${id},'fixture','revision')`;
      await runAsSystem("test administrative revocation", async () => {
        if (action === "reset")
          await resetAccountPassword({ prisma }, { kind: "id", id }, "generate");
        else
          await endDeactivatedAccess(
            {
              prisma,
              devices: { prisma },
              pushTokens: { remove: async () => {} },
              events: { notify: async () => {} },
            } as unknown as AccountStatusDeps,
            id,
          );
      });
      expect(await prisma.$queryRaw`SELECT id FROM pilot_web_push_devices WHERE id=${id}`).toEqual(
        [],
      );
    } finally {
      await prisma.user.deleteMany({ where: { id } });
      await db.pool.end();
    }
  },
);
