import type { TaughtSkill } from "@secondfire/contracts";
import { DEFAULT_COMPUTER_SCREEN } from "@secondfire/core";
import { useEffect, useRef } from "react";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { captureTeachGestures } from "./secondfire-teaching-capture"; // SECONDFIRE: teach-fast-input

export function TeachCaptureOverlay({
  botId,
  skill,
  enabled,
  screenWidth,
  screenHeight,
}: {
  botId: string;
  skill: TaughtSkill | null;
  enabled: boolean;
  screenWidth?: number;
  screenHeight?: number;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const rpc = useSpaceRpc();
  const width = screenWidth ?? DEFAULT_COMPUTER_SCREEN.width;
  const height = screenHeight ?? DEFAULT_COMPUTER_SCREEN.height;

  // SECONDFIRE: teach-fast-input
  const recordingId = skill?.status === "recording" ? skill.id : undefined;
  useEffect(() => {
    if (!enabled || !recordingId) return;
    const overlay = rootRef.current;
    if (!overlay) return;
    // SECONDFIRE: teach-fast-input
    return captureTeachGestures(overlay, botId, recordingId, width, height, (payload, signal) =>
      rpc.computer.input({ botId, kind: "batch", payload }, { signal }),
    );
  }, [botId, enabled, height, recordingId, rpc, width]); // SECONDFIRE: teach-fast-input

  if (!enabled || !skill || skill.status !== "recording") return null;

  return (
    <div
      ref={rootRef}
      data-testid="teach-capture-overlay"
      role="presentation"
      className="absolute inset-0 z-10 cursor-crosshair bg-transparent"
    />
  );
}
