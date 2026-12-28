import type { ComputerAction, JobPublisher, SandboxProvider } from "@secondfire/adapter-kit";
import { createAdapterContext } from "@secondfire/adapter-kit";
import { scheduleComputerSleep, toComputerRef } from "@secondfire/adapters";
import type { Actor, TeachGesture } from "@secondfire/contracts";
import { teachInputBatchSchema } from "@secondfire/contracts";
import {
  ClientError,
  computerInputForDomKey,
  modelPoint,
  sanitizeTeachRecordingEvent,
} from "@secondfire/core";
import type { Prisma, PrismaClient } from "@secondfire/db";
import { holdsComputerControl } from "./computer-control.js";

type Receipt = { sequence: number; applied: boolean };
type LockedRecording = { receipt: Receipt | null };

async function lockRecording(
  tx: Prisma.TransactionClient,
  actor: Actor,
  botId: string,
  leaseId: string,
  batch: { skillId: string; streamId: string },
) {
  const [recording] = await tx.$queryRaw<LockedRecording[]>`
    SELECT "secondfireInputSequences" -> ${batch.streamId} AS receipt
    FROM taught_skills
    WHERE id = ${batch.skillId} AND "spaceId" = ${actor.spaceId}
      AND "botId" = ${botId} AND "userId" = ${actor.userId}
      AND status = 'recording' AND ("expiresAt" IS NULL OR "expiresAt" > clock_timestamp())
      AND recording->>'controlLeaseId' = ${leaseId}
    FOR UPDATE
  `;
  return recording;
}

function staleInput() {
  return new ClientError("CONFLICT", "The recording no longer controls this computer.");
}

function uncertainInput() {
  return new ClientError("CONFLICT", "The previous recording input could not be confirmed.");
}

export function teachingDesktopActions(gestures: TeachGesture[]): ComputerAction[] {
  return gestures.flatMap((gesture): ComputerAction[] => {
    switch (gesture.kind) {
      case "key": {
        // These keysyms keep the native XTest path. Text requiring a keyboard layout keeps
        // the original xdotool type fallback through the in-container service.
        const desktop = computerInputForDomKey(gesture.key);
        if (gesture.modifiers?.length) {
          return [{ ...gesture, key: desktop.kind === "key" ? desktop.key : gesture.key }];
        }
        return [/^[a-z0-9]$/.test(gesture.key) ? gesture : desktop];
      }
      case "pointer": {
        const { screenScale: _, ...pointer } = gesture;
        return pointer.type === "up" ? [{ ...pointer, type: "move" }, pointer] : [pointer];
      }
      case "scroll": {
        const { x, y, screenScale: _, ...scroll } = gesture;
        return [{ kind: "pointer", type: "move", x, y }, scroll];
      }
      case "clipboard":
        return [{ kind: "clipboard", text: gesture.text }];
      default:
        throw new ClientError("BAD_REQUEST", "Invalid recording gesture.");
    }
  });
}

// Live input stays in X pixels. A playbook must describe the screenshot the bot sees.
export function recordingEvents(gestures: TeachGesture[], at: string) {
  return gestures.map((gesture) => {
    if (gesture.kind === "pointer" || gesture.kind === "scroll") {
      const point = modelPoint(gesture, gesture.screenScale ?? 1);
      return gesture.kind === "scroll"
        ? {
            at,
            kind: gesture.kind,
            ...point,
            type: gesture.direction,
            text: String(gesture.amount),
          }
        : { at, kind: gesture.kind, ...point, type: gesture.type, button: gesture.button };
    }
    return sanitizeTeachRecordingEvent({ at, ...gesture });
  });
}

export async function recordTeachingInputBatch(
  deps: { prisma: PrismaClient; sandbox: SandboxProvider; jobs: JobPublisher },
  actor: Actor,
  botId: string,
  computerId: string,
  leaseId: string,
  payload: unknown,
) {
  const parsed = teachInputBatchSchema.safeParse(payload);
  if (!parsed.success) throw new ClientError("BAD_REQUEST", "Invalid recording input.");
  const batch = parsed.data;
  // Approximate capture time with the client queue delay. The capture clock never controls access.
  const at = new Date(Date.now() - (batch.queuedMs ?? 0)).toISOString();

  const actions = teachingDesktopActions(batch.gestures);

  // Commit an intent before leaving Postgres. Crashes or ambiguous timeouts can lose an
  // acknowledgement, but a retry must never inject the same keystroke or click twice.
  const claimed = await deps.prisma.$transaction(async (tx) => {
    const row = await lockRecording(tx, actor, botId, leaseId, batch);
    if (!row) throw staleInput();
    const previous = row.receipt;
    if (
      previous &&
      (batch.sequence < previous.sequence ||
        (batch.sequence === previous.sequence && previous.applied))
    )
      return false;
    if (batch.sequence !== (previous?.sequence ?? 0) + 1 || previous?.applied === false)
      throw uncertainInput();
    await tx.$executeRaw`
      UPDATE taught_skills SET "secondfireInputSequences" = jsonb_set(
        COALESCE("secondfireInputSequences", '{}'::jsonb), ARRAY[${batch.streamId}]::text[],
        ${JSON.stringify({ sequence: batch.sequence, applied: false })}::jsonb
      ) WHERE id = ${batch.skillId}
    `;
    return true;
  });
  if (!claimed) return;

  const applied = await deps.prisma.$transaction(
    async (tx) => {
      // Match the computer-then-recording lock order used when ending a control lease.
      await tx.$queryRaw`SELECT id FROM computers WHERE id = ${computerId} FOR UPDATE`;
      const computer = await tx.computer.findUnique({ where: { id: computerId } });
      if (
        !computer?.providerRef ||
        computer.controlLeaseId !== leaseId ||
        computer.state !== "running" ||
        !holdsComputerControl(computer, botId, actor)
      )
        throw staleInput();
      const row = await lockRecording(tx, actor, botId, leaseId, batch);
      if (!row) throw staleInput();

      const result = await deps.sandbox.act(
        toComputerRef(computer),
        {
          actions,
          observe: false,
          userControlLeaseId: leaseId,
        },
        createAdapterContext(actor, botId, "skills.input"),
      );
      if (result.completed !== actions.length) throw uncertainInput();

      await tx.$executeRaw`
      UPDATE taught_skills SET
        recording = jsonb_set(recording, '{events}', COALESCE(recording->'events', '[]'::jsonb) || ${JSON.stringify(recordingEvents(batch.gestures, at))}::jsonb),
        "secondfireInputSequences" = jsonb_set("secondfireInputSequences", ARRAY[${batch.streamId}, 'applied']::text[], 'true'::jsonb),
        "updatedAt" = clock_timestamp()
      WHERE id = ${batch.skillId}
    `;
      await tx.computer.updateMany({ where: { id: computerId }, data: { updatedAt: new Date() } });
      return true;
    },
    { timeout: 25_000 },
  );
  if (applied) scheduleComputerSleep(deps.jobs, computerId);
}
