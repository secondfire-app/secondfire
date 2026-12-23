export {
  activeBotProposal,
  type BotProposalSession,
  syncBotProposalSession,
} from "./secondfire-computer-proposal.js";
export {
  computerIdFor,
  useBotProposal,
  useCommandPreview,
  useCurrentFreefallRules,
  withoutFreefallRule,
} from "./secondfire-computer-proposal-state.js";
export { hasEngineCard, useEngineCard } from "./secondfire-engine-card.js"; // SECONDFIRE: freefall-engine

export type PreviewState = "ready" | "proposed" | "running" | "stopped";

export type PreviewEvent = "propose" | "confirm" | "complete" | "stop";

export type PreviewSession = {
  botId: string | null;
  computerId: string | null;
  frameKey?: string;
  state: PreviewState;
};

export const COMMAND_PREVIEW_SCROLL = "scroll_down" as const;

// One proposal per mounted preview. Stop is immediate and final even if an earlier tap or
// in-flight completion arrives later.
export function commandPreview(state: PreviewState, event: PreviewEvent): PreviewState {
  if (event === "stop") return "stopped";
  if (event === "propose") return state === "ready" ? "proposed" : state;
  if (event === "confirm") return state === "proposed" ? "running" : state;
  return state === "running" ? "ready" : state;
}

// Keeps "stopped" across frame renewals or transient interruptions on the same bot and computer;
// resets on bot/computer switch or interactive control, and discards an unconfirmed or running
// proposal when the preview hides or the frame changes.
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
    return !next.visible && (session.state === "proposed" || session.state === "running")
      ? { ...session, state: "ready" }
      : session;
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
