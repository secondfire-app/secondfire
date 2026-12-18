export type PreviewState = "ready" | "proposed" | "stopped";

export type PreviewSession = {
  botId: string | null;
  computerId: string | null;
  frameKey?: string;
  state: PreviewState;
};

// One proposal per mounted preview. Stop is final even if an earlier tap is replayed.
export function commandPreview(state: PreviewState, event: "propose" | "stop"): PreviewState {
  if (event === "stop") return "stopped";
  return state === "ready" ? "proposed" : state;
}

// Keeps "stopped" across frame renewals on the same bot and computer in the same overlay session;
// resets on bot/computer switch or interactive control, and clears an unconfirmed proposal on frame change.
export function syncCommandPreview(
  session: PreviewSession,
  next: {
    botId: string;
    computerId: string | null;
    frameKey?: string;
    inControl: boolean;
  },
): PreviewSession {
  if (next.inControl) {
    return session.state === "ready" &&
      session.botId === next.botId &&
      session.computerId === next.computerId &&
      session.frameKey === next.frameKey
      ? session
      : { botId: next.botId, computerId: next.computerId, frameKey: next.frameKey, state: "ready" };
  }
  if (session.botId !== null && session.botId !== next.botId) {
    return {
      botId: next.botId,
      computerId: next.computerId,
      frameKey: next.frameKey,
      state: "ready",
    };
  }
  if (next.computerId === null) {
    return session;
  }
  if (session.computerId !== next.computerId) {
    return {
      botId: next.botId,
      computerId: next.computerId,
      frameKey: next.frameKey,
      state: "ready",
    };
  }
  if (session.frameKey !== next.frameKey) {
    return {
      botId: next.botId,
      computerId: next.computerId,
      frameKey: next.frameKey,
      state: session.state === "stopped" ? "stopped" : "ready",
    };
  }
  return session;
}
