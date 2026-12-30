import type {
  DashboardCardItem,
  HomeSendInput,
  HomeSendReceipt,
  HomeSendTarget,
} from "@secondfire/contracts";

/** A message and an effect must both still identify the proposal on screen. */
export function homeSendTarget({
  botId,
  threadId,
  messageId,
  blockIndex,
  runId,
  block,
  canAnswer,
  status,
  groupId,
}: DashboardCardItem): HomeSendTarget | null {
  if (
    !canAnswer ||
    groupId ||
    status !== "pending" ||
    !runId ||
    block.kind !== "ask" ||
    !block.approvalEffectId ||
    block.outgoingDraft ||
    block.detailFormat !== "text" ||
    !block.detail
  )
    return null;
  return {
    botId,
    threadId,
    messageId,
    blockIndex,
    runId,
    approvalEffectId: block.approvalEffectId,
  };
}

export function mailboxLabel(text: string) {
  const opening = text.indexOf("<");
  const name = text.slice(0, opening).trim();
  const address = text.slice(opening + 1, -1);
  if (
    opening > 0 &&
    !name.includes("@") &&
    text.endsWith(">") &&
    /^[^<>@\s]+@[^<>@\s]+$/.test(address)
  ) {
    return { name: name.replace(/^"([^"]+)"$/u, "$1"), address };
  }
  return { name: "", address: text };
}

export type SendCommand = Omit<HomeSendInput, "action">;
export type HomeDecision = {
  command: SendCommand;
  spaceId: string;
  recipient: string;
  /** A monotonic local estimate for drawing the countdown. Only the server can release. */
  until: number;
  state: HomeSendReceipt["state"] | "elapsed" | "asking" | "stopping" | "unknown";
};
export const unsettled = (state: HomeDecision["state"]) =>
  state === "asking" || state === "stopping" || state === "held" || state === "unknown";

export function canUndoSend(entry: HomeDecision, now: number) {
  return (
    entry.until > now &&
    (entry.state === "asking" || entry.state === "unknown" || entry.state === "held")
  );
}

type Start = Pick<HomeDecision, "spaceId" | "recipient" | "command">;
type Call = (spaceId: string, input: HomeSendInput) => Promise<HomeSendReceipt | null>;

/** Shared between Home and the floating undo strip. A second tap cannot create a new command.
 * Losing a response is not evidence that the server either authorized or cancelled the message. */
export function homeDecisions(call: Call, now: () => number) {
  let active: HomeDecision[] = [];
  const listeners = new Set<() => void>();
  const find = (version: string) => active.find((entry) => entry.command.version === version);
  const publish = (next: HomeDecision) => {
    active = [...active.filter((entry) => entry.command.version !== next.command.version), next];
    for (const listener of listeners) listener();
  };
  const receive = (entry: Start, receipt: HomeSendReceipt, at: number) => {
    const remaining = Math.min(
      5000,
      Math.max(0, Date.parse(receipt.releaseAt) - Date.parse(receipt.serverTime)),
    );
    // A delayed status must never reopen an expired button.
    const previous = find(entry.command.version);
    publish({
      ...entry,
      state:
        receipt.state === "invalid" &&
        Date.parse(receipt.serverTime) - Date.parse(receipt.releaseAt) >= 30_000
          ? "elapsed"
          : receipt.state,
      until: Math.min(previous?.until ?? Infinity, at + remaining),
    });
  };

  const reading = new Set<string>();
  async function send(entry: Start, action: HomeSendInput["action"]) {
    const { command, spaceId } = entry;
    const { version } = command;
    const previous = find(version);
    if (
      action === "reserve"
        ? previous
        : !previous || !unsettled(previous.state) || previous.state === "stopping"
    )
      return;
    if (action === "status" && (previous?.state === "asking" || reading.has(version))) return;
    const at = now();
    if (action === "cancel" && (!previous || !canUndoSend(previous, at))) return;
    if (action === "status") reading.add(version);
    else
      publish({
        ...entry,
        until: previous?.until ?? at + 5000,
        state: action === "reserve" ? "asking" : "stopping",
      });
    const sent = find(version);
    try {
      const receipt = await call(spaceId, { ...command, action });
      if (!sent || sent !== find(version)) return;
      if (receipt?.version === version) receive(sent, receipt, at);
      else publish({ ...sent, state: action === "reserve" ? "invalid" : "unknown" });
    } catch {
      if (sent && sent === find(version)) publish({ ...sent, state: "unknown" });
    } finally {
      if (action === "status") reading.delete(version);
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    snapshot: () => active,
    send,
    /** A reopened page or a second device can undo the very same hold. */
    observe(entry: Start, receipt: HomeSendReceipt, readAt = now()) {
      if (
        receipt.version !== entry.command.version ||
        find(receipt.version) ||
        receipt.state !== "held"
      )
        return;
      receive(entry, receipt, readAt);
    },
    forget(entry: HomeDecision) {
      if (entry !== find(entry.command.version)) return;
      active = active.filter((item) => item !== entry);
      for (const listener of listeners) listener();
    },
  };
}

type ReturnTime = {
  kind: "hour" | "five" | "before" | "tomorrow";
  at: number;
  tooLate: boolean;
};
export function returnTimes(now: Date, deadline?: string): ReturnTime[] {
  const due = deadline ? Date.parse(deadline) : Number.POSITIVE_INFINITY;
  const at = (day: number, hour: number) =>
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hour).getTime();
  const choices: ReturnTime[] = [];
  function add(kind: ReturnTime["kind"], time: number) {
    if (time > now.getTime() && !choices.some((option) => option.at === time))
      choices.push({ kind, at: time, tooLate: time >= due });
  }
  add("hour", now.getTime() + 3600000);
  if (due < at(1, 0)) add("before", due - 1800000);
  else add("five", at(0, 17));
  add("tomorrow", at(1, 8));
  return choices;
}
