import { isRecord } from "@secondfire/core";
import type { Prisma, PrismaClient } from "@secondfire/db";
import { uncertainEffectError } from "../../../lifecycle/run-effects.js";
import { INTERRUPTED } from "../mandatory-actions.prompt.js";
import type { ActionStatus } from "./group-outcome.js";

export type ActionProgress = { action: string; status: ActionStatus };

/**
 * Saves how far a group got right before its next action leaves, so an interruption, even of the
 * whole server, does not lose which ones were done. It throws when the effect is no longer this
 * run's to execute: nothing may leave then.
 */
export async function saveProgress(
  prisma: PrismaClient,
  effect: { id: string; kind: string },
  results: readonly ActionProgress[],
) {
  const result = { error: INTERRUPTED, uncertain: true, results: [...results] };
  const saved = await prisma.externalEffect.updateMany({
    where: { id: effect.id, status: "executing" },
    data: { result },
  });
  if (saved.count !== 1) throw uncertainEffectError(effect.kind);
}

/** How far each action of a stored group got, or nothing for an effect that was no group. */
export function savedProgress(result: unknown): ActionProgress[] | undefined {
  if (!isRecord(result) || !Array.isArray(result.results)) return;
  const actions = result.results.flatMap((item: unknown) =>
    isRecord(item) && typeof item.action === "string" && typeof item.status === "string"
      ? [{ action: item.action, status: item.status as ActionStatus }]
      : [],
  );
  return actions.length === result.results.length && actions.length ? actions : undefined;
}

/** Settles a group cut short with what was saved of it, for the turn that finds it again. */
export async function settleGroup(
  prisma: PrismaClient,
  effectId: string,
): Promise<Prisma.JsonValue | undefined> {
  const effect = await prisma.externalEffect.findUnique({
    where: { id: effectId },
    select: { status: true, result: true },
  });
  if (effect?.status !== "executing" || !savedProgress(effect.result)) return;
  const settled = await prisma.externalEffect.updateMany({
    where: { id: effectId, status: "executing" },
    data: { status: "uncertain" },
  });
  return settled.count === 1 ? effect.result : undefined;
}
