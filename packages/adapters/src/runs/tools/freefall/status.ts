import type { SecretStore } from "@secondfire/adapter-kit";
import type { ComputerStatus, ThreadMessage } from "@secondfire/contracts";
import { FreefallPlanSchema, matchesFreefallCard } from "@secondfire/contracts";
import { isFreefallEnabled, isRecord, SECONDFIRE_FREEFALL_EXPIRY_MS } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { freefallAccess } from "@secondfire/db";
import { bestEffort } from "@secondfire/logging/best-effort";
import { pendingUsername } from "./login.js";

const { enrollment, isPrivateComputer } = freefallAccess;

type Viewer = { spaceId: string; userId?: string; threadId?: string };
type VaultSource = { prisma: PrismaClient; secrets?: Pick<SecretStore, "load"> };

export async function freefallSnapshot<
  T extends { computer: ComputerStatus; threadId: string; messages: ThreadMessage[] },
>(deps: VaultSource, snapshot: T, spaceId: string, userId?: string) {
  const computer = await readFreefallStatus(
    deps.prisma,
    snapshot.computer,
    {
      spaceId,
      userId,
      threadId: snapshot.threadId,
    },
    Date.now(),
    deps,
  );
  const pending = computer.pendingProposal;
  if (!pending?.loginUsername) return { ...snapshot, computer };
  // Only the owner's live response carries the visible username. Keep stored
  // messages, events, approval details and the model's history unchanged.
  const messages = snapshot.messages.map((message) =>
    message.id !== pending.messageId
      ? message
      : {
          ...message,
          blocks: message.blocks.map((block) =>
            block.kind === "ask" &&
            block.status === "pending" &&
            block.approvalEffectId === pending.approvalEffectId
              ? { ...block, loginUsername: pending.loginUsername }
              : block,
          ),
        },
  );
  return { ...snapshot, messages, computer };
}

// Read only the requesting person's recent action on this computer. An answer to
// the chat card is never evidence that a command reached the intended document.
export async function readFreefallStatus(
  prisma: Pick<PrismaClient, "externalEffect" | "computer">,
  computer: ComputerStatus,
  viewer: Viewer,
  now = Date.now(),
  vault?: VaultSource,
): Promise<ComputerStatus> {
  const {
    pendingProposal: pending,
    freefallStatus: _previous,
    freefallUnavailable: _reason,
    ...rest
  } = computer;
  const { botId, computerId } = computer;
  const { userId, spaceId, threadId } = viewer;
  const owner = { spaceId, userId: userId ?? "", botId };
  const target = userId && isFreefallEnabled() ? enrollment(owner) : undefined;
  if (target === false) return { ...rest, freefallUnavailable: "invalid_assignment" };
  if (
    target &&
    (computer.mode !== "dedicated" ||
      computer.runsOnUserMachine ||
      !computerId ||
      !(await isPrivateComputer(
        prisma,
        owner,
        computerId,
        target.deviceId ? computer.kind : "docker",
      )))
  )
    return { ...rest, freefallUnavailable: "private_required" };
  if (
    userId &&
    isFreefallEnabled() &&
    target === undefined &&
    computerId &&
    !(await freefallAccess.unassignedComputer(prisma, spaceId, computerId))
  )
    return { ...rest, freefallUnavailable: "private_required" };
  if (pending && !pending.engineExpiresAt) return { ...rest, pendingProposal: pending };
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
  const parsed = FreefallPlanSchema.safeParse(effect.request.freefallEngine);
  if (!parsed.success) return rest;
  const plan = parsed.data;
  if (
    plan.site !== target.site ||
    plan.company !== target.company ||
    plan.computerId !== computerId ||
    effect.request.freefallSite !== plan.site
  )
    return rest;

  // A login approval is not evidence that a document opened or sign-in succeeded.
  if (plan.login && (!pending || effect.status !== "intended" || plan.expiresAt <= now))
    return rest;
  const report = (state: NonNullable<ComputerStatus["freefallStatus"]>["state"]) => ({
    ...rest,
    freefallStatus: { effectId: effect.id, state, company: plan.company, record: plan.record },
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
    return report("verified");
  if (effect.status === "denied" || (result.stopped === true && result.uncertain === false))
    return report("stopped");
  if (effect.status === "intended" && pending && effect.run.status === "waiting_input") {
    if (plan.expiresAt <= now) return report("expired");
    if (pending.approvalEffectId !== effect.id || !matchesFreefallCard(plan, pending)) return rest;
    if (plan.login && vault?.secrets) {
      const loginUsername = await bestEffort(
        "read pending login username",
        pendingUsername(vault.prisma, vault.secrets, owner, plan.site, plan.login),
      );
      if (loginUsername && Date.now() < plan.expiresAt)
        return { ...rest, pendingProposal: { ...pending, loginUsername } };
    }
    return { ...rest, pendingProposal: pending };
  }
  if (
    ["approved", "executing"].includes(effect.status) &&
    ["queued", "leased", "running"].includes(effect.run.status)
  )
    return report("checking");
  if (effect.status === "intended") return rest;
  return report("uncertain");
}
