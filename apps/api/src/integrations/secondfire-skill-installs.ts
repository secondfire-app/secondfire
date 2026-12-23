import type { Actor } from "@rakazo/contracts";
import type { Prisma } from "@rakazo/db";
import { requireSkillEditor } from "@rakazo/secondfire/data-levels";
import { pilotEnabled } from "@rakazo/secondfire/runtime";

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
