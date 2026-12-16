/** Active work recorded on a scratchpad item, without a new database status. */
export type WorkPhase = "in_progress" | "waiting_user" | "waiting_bot" | "done";

const MARKER =
  /^work-continuity:\s*phase=(in_progress|waiting_user|waiting_bot|done)(?:\s+peer="([^"]*)")?\s*$/;

export function parseWorkMarker(line: string): { phase: WorkPhase; peer?: string } | null {
  const match = MARKER.exec(line.trim());
  if (!match?.[1]) return null;
  const phase = match[1] as WorkPhase;
  return match[2] === undefined ? { phase } : { phase, peer: match[2] };
}

export function markerLine(phase: WorkPhase, peer?: string): string {
  if (phase === "waiting_bot" && peer) {
    return `work-continuity: phase=waiting_bot peer="${peer.replaceAll('"', "")}"`;
  }
  return `work-continuity: phase=${phase}`;
}

/** The machine line wins over a stale phase when the item is already checked off. */
export function workPhase(item: { status: string; notes: string | null }): WorkPhase | null {
  const parsed = parseWorkMarker((item.notes ?? "").split("\n")[0] ?? "");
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

/** A result arrived. Waiting on a bot becomes work in progress again. */
export function reopenWaitingBotNotes(notes: string | null | undefined): string | null {
  const lines = (notes ?? "").split("\n");
  if (parseWorkMarker(lines[0] ?? "")?.phase !== "waiting_bot") return null;
  lines[0] = markerLine("in_progress");
  return lines.join("\n");
}

export type WorkStatus =
  | { phase: "in_progress"; title: string }
  | { phase: "waiting_bot"; title: string; peer: string }
  | { phase: "waiting_user"; title: string };

/** Newest matching item wins. Callers pass items newest first. Done items are quiet. */
export function pickWorkStatus(
  items: readonly { title: string; status: string; notes: string | null }[],
): WorkStatus | null {
  let waitingBot: Extract<WorkStatus, { phase: "waiting_bot" }> | undefined;
  let waitingUser: Extract<WorkStatus, { phase: "waiting_user" }> | undefined;
  for (const item of items) {
    const phase = workPhase(item);
    if (phase === "in_progress") return { phase, title: item.title };
    if (phase === "waiting_bot" && !waitingBot) {
      waitingBot = {
        phase,
        title: item.title,
        peer: parseWorkMarker((item.notes ?? "").split("\n")[0] ?? "")?.peer ?? "",
      };
    }
    if (phase === "waiting_user" && !waitingUser) waitingUser = { phase, title: item.title };
  }
  return waitingBot ?? waitingUser ?? null;
}
