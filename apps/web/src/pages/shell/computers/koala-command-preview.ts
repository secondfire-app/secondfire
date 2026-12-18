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

// Keeps "stopped" across frame renewals or transient interruptions on the same bot and computer;
// resets on bot/computer switch or interactive control, and discards an unconfirmed proposal when
// the preview hides or the frame changes.
export function syncCommandPreview(
  session: PreviewSession,
  next: {
    botId: string;
    computerId: string | null;
    frameKey?: string;
    inControl: boolean;
    visible: boolean;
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
    return !next.visible && session.state === "proposed" ? { ...session, state: "ready" } : session;
  }
  if (session.computerId !== next.computerId) {
    return {
      botId: next.botId,
      computerId: next.computerId,
      frameKey: next.frameKey,
      state: "ready",
    };
  }
  const nextState =
    session.frameKey !== next.frameKey || !next.visible
      ? session.state === "stopped"
        ? "stopped"
        : "ready"
      : session.state;
  if (session.frameKey === next.frameKey && session.state === nextState) {
    return session;
  }
  return {
    botId: next.botId,
    computerId: next.computerId,
    frameKey: next.frameKey,
    state: nextState,
  };
}
