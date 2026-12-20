import type { ComputerStatus } from "@rakazo/contracts";
import { isFreefallEnabled, isRecord, SECONDFIRE_FREEFALL_EXPIRY_MS } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { enrollment } from "./enrollment.js";
import { EnginePlanSchema, engineDetail } from "./secondfire-engine.js";

type Viewer = { spaceId: string; userId?: string; threadId?: string };

// Read only the requesting person's recent action on this computer. An answer to
// the chat card is never evidence that a command reached the intended document.
export async function readFreefallStatus(
  prisma: Pick<PrismaClient, "externalEffect">,
  computer: ComputerStatus,
  viewer: Viewer,
  now = Date.now(),
): Promise<ComputerStatus> {
  const { pendingProposal: pending, freefallStatus: _previous, ...rest } = computer;
  if (pending && !pending.engineExpiresAt) return computer;
  const { botId, computerId } = computer;
  const { userId, spaceId, threadId } = viewer;
  if (
    !isFreefallEnabled() ||
    !userId ||
    !computerId ||
    (pending && threadId && pending.threadId !== threadId) ||
    computer.kind !== "docker" ||
    computer.runsOnUserMachine ||
    computer.controlledByOther ||
    computer.takeoverRequested ||
    computer.controlHolder === "user" ||
    // At boot a bot holds the screen without a human control lease or controlBotId.
    (computer.controlHolder === "bot" && computer.controlBotId && computer.controlBotId !== botId)
  )
    return rest;
  const owner = { spaceId, userId, botId };
  const target = enrollment(owner);
  if (!target || target.deviceId) return rest;
  const effect = await prisma.externalEffect.findFirst({
    where: {
      spaceId,
      kind: "browser_act",
      ...(pending ? { id: pending.approvalEffectId, runId: pending.runId } : {}),
      run: { ...owner, threadId: pending?.threadId ?? threadId },
      request: { path: ["freefallEngine", "computerId"], equals: computerId },
      updatedAt: { gte: new Date(now - SECONDFIRE_FREEFALL_EXPIRY_MS) },
    },
    orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      request: true,
      result: true,
      status: true,
      run: { select: { status: true } },
    },
  });
  if (!effect || !isRecord(effect.request)) return rest;
  const parsed = EnginePlanSchema.safeParse(effect.request.freefallEngine);
  if (!parsed.success) return rest;
  const plan = parsed.data;
  if (
    plan.site !== target.site ||
    plan.company !== target.company ||
    plan.computerId !== computerId ||
    effect.request.freefallSite !== plan.site
  )
    return rest;

  const name = `Scheda ${plan.record} di ${plan.company}`;
  const report = (state: NonNullable<ComputerStatus["freefallStatus"]>["state"], text: string) => ({
    ...rest,
    freefallStatus: { effectId: effect.id, state, text },
  });
  const result = isRecord(effect.result) ? effect.result : {};
  if (
    effect.status === "completed" &&
    result.ok === true &&
    result.verified === true &&
    result.completed === 1 &&
    result.record === plan.record &&
    !result.uncertain &&
    !result.stopped &&
    !result.error
  )
    return report("verified", `${name} aperta e verificata.`);
  if (effect.status === "denied" || (result.stopped === true && result.uncertain === false))
    return report("stopped", `${name}. Azione interrotta.`);
  if (effect.status === "intended" && pending && effect.run.status === "waiting_input") {
    if (plan.expiresAt <= now) return report("stopped", `${name}. Proposta scaduta.`);
    if (
      pending.engineExpiresAt !== plan.expiresAt ||
      pending.approvalEffectId !== effect.id ||
      pending.detail !== engineDetail(plan) ||
      (pending.site && pending.site !== plan.site) ||
      (pending.temporaryTarget && pending.temporaryTarget !== plan.site) ||
      (pending.allowAlways && !pending.site) ||
      (plan.verdict === "confirm" && (pending.allowAlways || pending.temporaryTarget))
    )
      return rest;
    return { ...rest, pendingProposal: pending };
  }
  if (
    ["approved", "executing"].includes(effect.status) &&
    ["queued", "leased", "running"].includes(effect.run.status)
  )
    return report("checking", `${name}. Verifica in corso…`);
  if (effect.status === "intended") return rest;
  return report("uncertain", `${name}. Esito incerto. Controlla prima di riprovare.`);
}
