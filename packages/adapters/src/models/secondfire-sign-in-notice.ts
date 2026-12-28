import type { PrismaClient } from "@secondfire/db";
import { runAsSystem } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging";

/** The notice that a model sign-in is about to end, for someone who uses the app in Italian. */
export async function italianSignInNotice(
  prisma: PrismaClient,
  userId: string,
  name: string,
  days: number,
): Promise<{ title: string; body: string } | undefined> {
  const user = await bestEffort(
    "read the language of an expiring sign-in notice",
    runAsSystem("read the language of an expiring sign-in notice", async () =>
      prisma.user.findUnique({ where: { id: userId }, select: { locale: true } }),
    ),
  );
  if (user?.locale?.split("-")[0] !== "it") return;
  const when = days <= 0 ? "scade oggi" : days === 1 ? "scade domani" : `scade fra ${days} giorni`;
  return {
    title: `Accesso a ${name} in scadenza`,
    body: `Il tuo accesso a ${name} ${when}. Accedi di nuovo da Impostazioni → Modelli, così i tuoi agenti e le routine continuano a lavorare.`,
  };
}
