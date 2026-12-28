import type { PrismaClient } from "@secondfire/db";
import { ciphertextKeyId, contentEncryptionOf, decryptText, encryptText } from "@secondfire/db";
import type { PilotActor } from "../data-levels.js";

export function chatContent(prisma: PrismaClient, actor: PilotActor) {
  const ring = contentEncryptionOf(prisma)?.ring;
  const site = (table: string, rowId: string, owner: string) => ({
    table,
    rowId,
    owner,
    column: "body",
  });
  return {
    async seal(table: string, id: string, owner: string, body: string) {
      if (!ring) return body;
      return encryptText(await ring.current(actor.spaceId), site(table, id, owner), body);
    },
    async open(table: string, id: string, owner: string, body: string) {
      const keyId = ciphertextKeyId(body);
      if (!keyId) return body;
      if (!ring) throw new Error("Secondfire chat content requires the space encryption key");
      const key = await ring.byId(keyId);
      if (key.spaceId !== actor.spaceId)
        throw new Error("Secondfire chat content has the wrong space key");
      return decryptText(key, site(table, id, owner), body);
    },
  };
}

export async function readPilotSpaceRules(prisma: PrismaClient, actor: PilotActor) {
  const [row] = await prisma.$queryRaw<
    { body: string }[]
  >`SELECT body FROM secondfire_pilot_space_rules`;
  return row
    ? chatContent(prisma, actor).open(
        "koala_pilot_space_rules",
        actor.spaceId,
        actor.spaceId,
        row.body,
      )
    : "";
}
