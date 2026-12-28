import type { Actor } from "@secondfire/contracts";
import type { Prisma } from "@secondfire/db";
import { requireSkillEditor } from "@secondfire/secondfire/data-levels";
import { pilotEnabled } from "@secondfire/secondfire/runtime";

export async function requireSkillInstallRemoval(
  tx: Pick<Prisma.TransactionClient, "agentSkill" | "$queryRaw">,
  actor: Actor,
  install: { id: string; kind: string },
) {
  if (!pilotEnabled()) return;
  if (
    install.kind === "skill" ||
    (install.kind === "plugin" &&
      (await tx.agentSkill.findFirst({ where: { installId: install.id }, select: { id: true } })))
  ) {
    await requireSkillEditor(tx, actor);
  }
}
