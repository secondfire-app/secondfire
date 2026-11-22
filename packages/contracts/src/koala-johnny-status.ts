import { oc } from "@orpc/contract";
import * as z from "zod";
import { Id } from "./ids.js";

/**
 * Koala fork, lo stato di Johnny si vede (22/11/2026), asked by the owner: «Non riesco a capire
 * se hai ricevuto il messaggio e se stai pensando». Johnny is a person plus a session on a Mac,
 * reached through a bridge: an answer can take ten seconds or twenty minutes. Whoever reads the
 * chat sees one line with the true state of the chat's latest case.
 *
 * The rule of honesty: «working» is shown only once the bridge confirmed it handed the case to
 * the direction. Without that confirmation the line says Johnny is not connected.
 */
export const KOALA_JOHNNY_STATUS_NOTE_MAX = 80;
/** How long the bridge has to confirm the hand-over before the chat says «not connected». */
export const KOALA_JOHNNY_STATUS_CONFIRM_MS = 60_000;
/** Handed over, but no answer and no note for this long: «Johnny has not answered yet». */
export const KOALA_JOHNNY_STATUS_SILENT_MS = 15 * 60_000;
/** A case nobody closed stops showing after a day: the line is never a fixed one. */
export const KOALA_JOHNNY_STATUS_MAX_AGE_MS = 24 * 60 * 60_000;
/** The marker of the thread.meta event that says the state of the chat's case changed. */
export const KOALA_JOHNNY_STATUS_EVENT = "koalaJohnnyStatus";

export const KoalaJohnnyChatStatusSchema = z.object({
  caseId: Id,
  createdAt: z.string(),
  /** The moment by which the bridge must have confirmed the hand-over. */
  confirmBy: z.string(),
  deliveredAt: z.string().nullable(),
  lastActivityAt: z.string().nullable(),
  note: z.string().max(KOALA_JOHNNY_STATUS_NOTE_MAX).nullable(),
  /** Whether the direction's bridge was connected when the server answered. */
  bridgeConnected: z.boolean(),
});
export type KoalaJohnnyChatStatus = z.infer<typeof KoalaJohnnyChatStatusSchema>;

export type KoalaJohnnyPhase = "received" | "working" | "note" | "offline" | "silent";

export type KoalaJohnnyPhaseView = {
  phase: KoalaJohnnyPhase;
  /** Whole minutes since the hand-over, for «da 3 min»; 0 before the hand-over. */
  minutes: number;
  /** When the phase changes by time alone; null when only an event changes it. */
  nextChangeAt: number | null;
};

function time(value: string | null): number | null {
  if (!value) return null;
  const at = Date.parse(value);
  return Number.isFinite(at) ? at : null;
}

/** What the chat shows for a case at a given moment. Pure: thresholds and nothing else. */
export function koalaJohnnyPhase(status: KoalaJohnnyChatStatus, now: number): KoalaJohnnyPhaseView {
  const deliveredAt = time(status.deliveredAt);
  if (deliveredAt === null) {
    const confirmBy = time(status.confirmBy) ?? 0;
    return !status.bridgeConnected || now >= confirmBy
      ? { phase: "offline", minutes: 0, nextChangeAt: null }
      : { phase: "received", minutes: 0, nextChangeAt: confirmBy };
  }
  const lastTouch = Math.max(deliveredAt, time(status.lastActivityAt) ?? 0);
  const silentAt = lastTouch + KOALA_JOHNNY_STATUS_SILENT_MS;
  const minutes = Math.max(0, Math.floor((now - deliveredAt) / 60_000));
  if (now >= silentAt) return { phase: "silent", minutes, nextChangeAt: null };
  return { phase: status.note ? "note" : "working", minutes, nextChangeAt: silentAt };
}

/** Whether a case nobody closed is too old to keep a line in its chat. */
export function koalaJohnnyStatusExpired(createdAt: number, now: number): boolean {
  return now - createdAt > KOALA_JOHNNY_STATUS_MAX_AGE_MS;
}

/**
 * The direction's note as plain text on one line: no control or direction-changing characters,
 * spaces folded, at most 80 characters. Empty when nothing readable is left.
 */
export function koalaJohnnyCleanNote(value: string): string {
  const text = [...value]
    .map((char) => {
      const code = char.codePointAt(0) ?? 0;
      const hidden =
        code < 32 ||
        (code >= 127 && code < 160) ||
        code === 0x2028 ||
        code === 0x2029 ||
        // Zero-width and direction marks: a note never reorders or hides the words around it.
        (code >= 0x200b && code <= 0x200f) ||
        (code >= 0x202a && code <= 0x202e) ||
        (code >= 0x2066 && code <= 0x2069) ||
        code === 0xfeff;
      return hidden ? " " : char;
    })
    .join("")
    .replace(/\s+/g, " ")
    .trim();
  const chars = [...text];
  return chars.length > KOALA_JOHNNY_STATUS_NOTE_MAX
    ? `${chars
        .slice(0, KOALA_JOHNNY_STATUS_NOTE_MAX - 1)
        .join("")
        .trimEnd()}…`
    : text;
}

/** Whether a live event of a chat says the state of its Johnny case changed. */
export function isKoalaJohnnyStatusEvent(event: {
  type: string;
  payload: Record<string, unknown>;
}): boolean {
  return (
    event.type === "thread.meta" && typeof event.payload[KOALA_JOHNNY_STATUS_EVENT] === "string"
  );
}

export const koalaJohnnyStatusContract = {
  /** The state of the chat's latest open case, for whoever reads the chat; null without one. */
  get: oc.input(z.strictObject({ threadId: Id })).output(
    z.object({
      status: KoalaJohnnyChatStatusSchema.nullable(),
      /** The server's clock, so thresholds do not depend on the device's. */
      now: z.string(),
    }),
  ),
};

/** What the bridge and the direction's script tell the server about one open case. */
export const koalaJohnnyStatusWriteContract = {
  /** The bridge handed the case to the direction. Johnny's account only. */
  delivered: oc
    .input(z.strictObject({ id: Id }))
    .output(z.object({ ok: z.literal(true), deliveredAt: z.string() })),
  /** A short note of what the direction is doing. Wakes nobody, writes no message. */
  note: oc
    .input(z.strictObject({ id: Id, note: z.string().trim().min(1).max(400) }))
    .output(z.object({ ok: z.literal(true), note: z.string() })),
  /**
   * The direction read the case and there is nothing to answer («ok, grazie» in a followed
   * chat): the case closes without a message, and its line leaves the chat.
   */
  settle: oc.input(z.strictObject({ id: Id })).output(z.object({ ok: z.literal(true) })),
};
