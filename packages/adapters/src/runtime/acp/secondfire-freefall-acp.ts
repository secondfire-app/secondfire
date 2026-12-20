import type { AgentRunRequest } from "@rakazo/adapter-kit";
import { isFreefallEnabled } from "@rakazo/core";
import type { FreefallSource } from "../../runs/tools/secondfire-freefall-source.js";
import { resultSource } from "../../runs/tools/secondfire-freefall-source.js";
import type { AgentSession } from "./acp-sessions.js";

// ACP can retain tool results beyond the server's history window. Its session object
// survives resume/load, but never a failed resume, a new chat or a parallel turn.
const remembered = new WeakMap<AgentSession, FreefallSource>();
const unknown: FreefallSource = { kind: "other", tool: "none" };

export function acpSessionReads(request: AgentRunRequest) {
  const enabled = isFreefallEnabled();
  let active: AgentSession | undefined;
  return {
    // The local tool server is already listening during session setup.
    ready: () => !enabled || !!active,
    async start(session: AgentSession, fresh: boolean) {
      if (!enabled) return;
      const previous: FreefallSource = fresh
        ? { kind: "local", tool: "none" }
        : (remembered.get(session) ?? unknown);
      if (previous.kind !== "local")
        await request.onSecondfireHistoryRead?.(previous.kind, previous.tool);
      remembered.set(session, previous);
      active = session;
    },
    record(result?: { content: unknown[] }) {
      if (!active) return;
      const previous = remembered.get(active);
      const source = resultSource(result) ?? unknown;
      if (previous?.kind === "local" || (previous?.kind === "web" && source.kind === "other"))
        remembered.set(active, source);
    },
  };
}
