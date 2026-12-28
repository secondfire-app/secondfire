import type { PilotStop } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";

/** What Pilot itself writes in a chat, by catalog id, so the reader gets their own language. */
const texts = {
  nothing: /*i18n*/ { id: "K-K8-J", message: "Nothing was running on a computer." },
  stopped: /*i18n*/ {
    id: "lRP01t",
    message: "Stopped. The computer was turned off, so nothing else will run.",
  },
  started: /*i18n*/ {
    id: "OyzIIK",
    message: "Stopped. A command had already started on the computer: check its result.",
  },
  unconfirmed: /*i18n*/ {
    id: "gS9Ilb",
    message:
      "Stop sent, but the computer has not confirmed it. Check the computer before going on.",
  },
};

/** What Stop did, once the computers answered, in the language of one person's account. */
export async function pilotStopNote(
  prisma: Pick<PrismaClient, "user">,
  userId: string,
  { state, commandStarted }: PilotStop,
) {
  const { id, message } = texts[state === "stopped" && commandStarted ? "started" : state];
  const [user, { default: catalog }] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { locale: true } }),
    import("@secondfire/i18n/secondfire-catalog", { with: { type: "json" } }),
  ]);
  const locale = user?.locale ?? "en";
  const languages: Record<string, Record<string, { translation: string }>> = catalog;
  return (languages[locale] ?? languages[locale.split("-")[0]!])?.[id]?.translation ?? message;
}
