import { isRecord } from "@secondfire/core";

export function hasComputerProposal(payload: Record<string, unknown>) {
  return (
    Array.isArray(payload.blocks) &&
    payload.blocks.some(
      (block) => isRecord(block) && block.kind === "ask" && block.computerProposal === true,
    )
  );
}

export function proposalMessageId(payload: Record<string, unknown>) {
  return hasComputerProposal(payload) && typeof payload.messageId === "string"
    ? payload.messageId
    : undefined;
}

export function withProposal(route: string, messageId?: string) {
  return messageId ? `${route}?m=${encodeURIComponent(messageId)}` : route;
}
