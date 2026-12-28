import type { ComputerProposal } from "@secondfire/contracts";
import { describe, expect, it } from "vitest";
import { activeBotProposal, syncBotProposalSession } from "./secondfire-computer-proposal.js";

const p1: ComputerProposal = {
  approvalEffectId: "eff-1",
  runId: "run-1",
  threadId: "thread-1",
  messageId: "msg-1",
  text: "Apri la pagina example.com",
};

const p2: ComputerProposal = {
  approvalEffectId: "eff-2",
  runId: "run-1",
  threadId: "thread-1",
  messageId: "msg-2",
  text: "Clicca su Invia",
};

describe("syncBotProposalSession", () => {
  it("keeps Stop across frame renewals, reveals a newer proposal, and resets on bot switch or takeover", () => {
    const initial = {
      botId: "bot-1",
      computerId: "comp-1",
      stoppedProposalId: "eff-1",
      inFlight: null,
    };

    // Same stopped proposal stays hidden; empty pending proposal preserves stopped state.
    expect(activeBotProposal(p1, initial)).toBeUndefined();
    const afterClear = syncBotProposalSession(initial, {
      botId: "bot-1",
      computerId: "comp-1",
      inControl: false,
      proposalId: null,
    });
    expect(afterClear.stoppedProposalId).toBe("eff-1");

    // A newer proposal supersedes the stopped id and becomes active.
    const nextProposal = syncBotProposalSession(afterClear, {
      botId: "bot-1",
      computerId: "comp-1",
      inControl: false,
      proposalId: p2.approvalEffectId,
    });
    expect(nextProposal.stoppedProposalId).toBeNull();
    expect(activeBotProposal(p2, nextProposal)).toEqual(p2);

    // Switching bot resets stopped state cleanly.
    const switchedBot = syncBotProposalSession(initial, {
      botId: "bot-2",
      computerId: "comp-1",
      inControl: false,
      proposalId: null,
    });
    expect(switchedBot.stoppedProposalId).toBeNull();

    // Switching computer resets stopped state cleanly.
    const switchedComputer = syncBotProposalSession(initial, {
      botId: "bot-1",
      computerId: "comp-2",
      inControl: false,
      proposalId: null,
    });
    expect(switchedComputer.stoppedProposalId).toBeNull();

    // Taking interactive control resets stopped state cleanly.
    const controlled = syncBotProposalSession(initial, {
      botId: "bot-1",
      computerId: "comp-1",
      inControl: true,
      proposalId: null,
    });
    expect(controlled.stoppedProposalId).toBeNull();
  });
});
