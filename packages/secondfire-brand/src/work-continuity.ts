/** Active work recorded on a scratchpad item, without a new database status. */
export type WorkPhase = "in_progress" | "waiting_user" | "waiting_bot" | "done";

/** Continuation cap that paused an open item without marking it done. */
export type WorkStopReason = "run_cap" | "item_cap";

export type WorkMarker = {
  phase: WorkPhase;
  peer?: string;
  threadId?: string;
  spent: number;
  stopReason?: WorkStopReason;
};

const MARKER =
  /^work-continuity:\s*phase=(in_progress|waiting_user|waiting_bot|done)(?:\s+peer="([^"]*)")?(?:\s+thread="([^"]*)")?(?:\s+spent=(\d+))?(?:\s+stop=(run_cap|item_cap))?\s*$/;

export function parseWorkMarker(line: string): WorkMarker | null {
  const match = MARKER.exec(line.trim());
  if (!match?.[1]) return null;
  const phase = match[1] as WorkPhase;
  const marker: WorkMarker = { phase, spent: match[4] ? Number(match[4]) : 0 };
  if (match[2] !== undefined) marker.peer = match[2];
  if (match[3]) marker.threadId = match[3];
  if (match[5]) marker.stopReason = match[5] as WorkStopReason;
  return marker;
}

export function markerLine(
  phase: WorkPhase,
  peer?: string,
  extra?: { threadId?: string; spent?: number; stopReason?: WorkStopReason },
): string {
  const parts = [`work-continuity: phase=${phase}`];
  if (phase === "waiting_bot" && peer) parts.push(`peer="${peer.replaceAll('"', "")}"`);
  if (extra?.threadId) parts.push(`thread="${extra.threadId.replaceAll('"', "")}"`);
  if (extra?.spent) parts.push(`spent=${extra.spent}`);
  if (phase === "in_progress" && extra?.stopReason) parts.push(`stop=${extra.stopReason}`);
  return parts.join(" ");
}

function firstMarker(notes: string | null | undefined): WorkMarker | null {
  return parseWorkMarker((notes ?? "").split("\n")[0] ?? "");
}

/** The machine line wins over a stale phase when the item is already checked off. */
export function workPhase(item: { status: string; notes: string | null }): WorkPhase | null {
  const parsed = firstMarker(item.notes);
  if (!parsed) return null;
  if (item.status === "done") return "done";
  return parsed.phase;
}

export function scratchpadStatusForPhase(phase: WorkPhase): "open" | "parked" | "done" {
  if (phase === "in_progress") return "open";
  if (phase === "done") return "done";
  return "parked";
}

/** Notes a person can read. The machine line stays off the screen. */
export function visibleWorkNotes(notes: string | null | undefined): string {
  if (!notes) return "";
  const lines = notes.split("\n");
  if (parseWorkMarker(lines[0] ?? "")) lines.shift();
  return lines.join("\n").trim();
}

/**
 * A result arrived from `peer`. Waiting on that bot becomes work in progress again.
 * An empty peer reopens any waiting note. Spent and the chat stay as they were.
 */
export function reopenWaitingBotNotes(notes: string | null | undefined, peer = ""): string | null {
  const lines = (notes ?? "").split("\n");
  const parsed = parseWorkMarker(lines[0] ?? "");
  if (parsed?.phase !== "waiting_bot") return null;
  if (peer && parsed.peer && parsed.peer !== peer) return null;
  lines[0] = markerLine("in_progress", undefined, {
    threadId: parsed.threadId,
    spent: parsed.spent,
  });
  return lines.join("\n");
}

/** One more scheduled step for open work in this chat. Other chats, parked notes, and exhausted items stay put. */
export function bumpWorkSpent(notes: string, threadId: string, maxSpent?: number): string | null {
  const lines = notes.split("\n");
  const parsed = parseWorkMarker(lines[0] ?? "");
  if (parsed?.phase !== "in_progress") return null;
  if (parsed.threadId && parsed.threadId !== threadId) return null;
  if (maxSpent !== undefined && parsed.spent >= maxSpent) return null;
  lines[0] = markerLine("in_progress", undefined, {
    threadId: parsed.threadId,
    spent: parsed.spent + 1,
  });
  return lines.join("\n");
}

/** Record why automatic continuation stopped on an open item, keeping it open and recoverable. */
export function markWorkStopped(
  notes: string,
  threadId: string,
  stopReason: WorkStopReason,
): string | null {
  const lines = notes.split("\n");
  const parsed = parseWorkMarker(lines[0] ?? "");
  if (parsed?.phase !== "in_progress") return null;
  if (parsed.threadId && parsed.threadId !== threadId) return null;
  if (parsed.stopReason === stopReason) return null;
  if (stopReason === "run_cap" && parsed.stopReason === "item_cap") return null;
  lines[0] = markerLine("in_progress", undefined, {
    threadId: parsed.threadId,
    spent: parsed.spent,
    stopReason,
  });
  return lines.join("\n");
}

export type WorkStatus =
  | { phase: "in_progress"; title: string; stopReason?: WorkStopReason }
  | { phase: "waiting_bot"; title: string; peer: string }
  | { phase: "waiting_user"; title: string };

function showsInThread(marker: WorkMarker, threadId: string | undefined): boolean {
  if (threadId) return !marker.threadId || marker.threadId === threadId;
  return !marker.threadId;
}

/** Newest matching item wins. Callers pass items newest first. Done items are quiet. */
export function pickWorkStatus(
  items: readonly { title: string; status: string; notes: string | null }[],
  threadId?: string,
): WorkStatus | null {
  let waitingBot: Extract<WorkStatus, { phase: "waiting_bot" }> | undefined;
  let waitingUser: Extract<WorkStatus, { phase: "waiting_user" }> | undefined;
  for (const item of items) {
    const marker = firstMarker(item.notes);
    if (!marker || !showsInThread(marker, threadId)) continue;
    const phase = item.status === "done" ? "done" : marker.phase;
    if (phase === "in_progress") {
      return marker.stopReason
        ? { phase, title: item.title, stopReason: marker.stopReason }
        : { phase, title: item.title };
    }
    if (phase === "waiting_bot" && !waitingBot) {
      waitingBot = { phase, title: item.title, peer: marker.peer ?? "" };
    }
    if (phase === "waiting_user" && !waitingUser) waitingUser = { phase, title: item.title };
  }
  return waitingBot ?? waitingUser ?? null;
}
