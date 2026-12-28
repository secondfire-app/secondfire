import type { NotificationMessage } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import { runAsSystem } from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import {
  pilotRunHasRestrictedData,
  pilotThreadArtifactMessages,
} from "@secondfire/secondfire/data-levels";
import { pilotEnabled } from "@secondfire/secondfire/runtime";

export async function secondfireChatNotice(
  prisma: PrismaClient,
  message: NotificationMessage,
  recipients: string[],
  privateProposal = false,
): Promise<(userId: string) => NotificationMessage> {
  if (!pilotEnabled() || !recipients.length) return () => message;
  const restricted =
    privateProposal ||
    (await runAsSystem("check chat notice classification", async () =>
      pilotRunHasRestrictedData(prisma, {
        ...message,
        history: await pilotThreadArtifactMessages(prisma, message.threadId),
      }),
    ).catch((error) => {
      getLogger().error("chat notice classification", error);
      return true;
    }));
  if (!restricted) return () => message;
  const generic = { ...message, title: "Chat update", body: "Open the chat to see the update." };
  const people = await runAsSystem("read locales for chat notices", () =>
    prisma.user.findMany({ where: { id: { in: recipients } }, select: { id: true, locale: true } }),
  ).catch((error) => {
    getLogger().error("chat notice locale lookup", error);
    return [];
  });
  const italian = new Set(
    people.filter(({ locale }) => locale?.split("-")[0] === "it").map(({ id }) => id),
  );
  if (!italian.size) return () => generic;
  const { default: catalog } = await import("@secondfire/i18n/secondfire-catalog", {
    with: { type: "json" },
  });
  const localized = {
    ...generic,
    title: catalog.it.zyvUyw.translation,
    body: catalog.it.aNCLm7.translation,
  };
  return (userId) => (italian.has(userId) ? localized : generic);
}
