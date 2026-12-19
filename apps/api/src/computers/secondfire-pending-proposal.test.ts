import { afterEach, describe, expect, it, vi } from "vitest";
import { toComputerStatus } from "./computer-status.js";
import {
  findPendingComputerProposalFromMessages,
  loadPendingComputerProposal,
} from "./secondfire-pending-proposal.js";

const ENV_KEYS = ["SECONDFIRE_PILOT", "SECONDFIRE_COMPUTER_LAB"] as const;

const savedEnv = Object.fromEntries(ENV_KEYS.map((key) => [key, process.env[key]]));

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

const baseComputer = {
  id: "comp-1",
  kind: "docker",
  state: "running",
  scope: "team",
  controlHolder: "none",
  controlBotId: null,
  homeRevision: "rev-1",
  providerRef: "ref-1",
};

describe("secondfire pending computer proposal", () => {
  const freefallEnv = { SECONDFIRE_PILOT: "1", SECONDFIRE_COMPUTER_LAB: "1" };

  it("extracts the newest unanswered computerProposal ask for the viewer from snapshot messages", () => {
    const proposal = findPendingComputerProposalFromMessages(
      [{ id: "run-1", status: "waiting_input", userId: "user-1" }],
      [
        {
          id: "msg-1",
          threadId: "thread-1",
          runId: "run-1",
          role: "bot",
          blocks: [
            {
              kind: "ask",
              approvalEffectId: "eff-1",
              computerProposal: true,
              text: "Apri la pagina example.com",
              detail: "https://example.com/pricing",
              detailFormat: "text",
              status: "pending",
              actions: [
                { id: "allow", label: "Confirm" },
                { id: "deny", label: "Stop" },
              ],
            },
          ],
        },
      ],
      "user-1",
      freefallEnv,
    );
    expect(proposal).toEqual({
      approvalEffectId: "eff-1",
      runId: "run-1",
      threadId: "thread-1",
      messageId: "msg-1",
      text: "Apri la pagina example.com",
      detail: "https://example.com/pricing",
      detailFormat: "text",
    });

    // Hidden from other viewers and when Freefall is off.
    expect(
      findPendingComputerProposalFromMessages(
        [{ id: "run-1", status: "waiting_input", userId: "user-1" }],
        [
          {
            id: "msg-1",
            threadId: "thread-1",
            runId: "run-1",
            role: "bot",
            blocks: [
              {
                kind: "ask",
                approvalEffectId: "eff-1",
                computerProposal: true,
                text: "Apri la pagina example.com",
                status: "pending",
              },
            ],
          },
        ],
        "user-2",
        freefallEnv,
      ),
    ).toBeUndefined();

    expect(
      findPendingComputerProposalFromMessages(
        [{ id: "run-1", status: "waiting_input", userId: "user-1" }],
        [],
        "user-1",
        { SECONDFIRE_PILOT: "1", SECONDFIRE_COMPUTER_LAB: "0" },
      ),
    ).toBeUndefined();
  });

  it("loads a pending proposal from the database only when Freefall is enabled", async () => {
    const findManyRuns = vi.fn(async () => [{ id: "run-1", threadId: "thread-1" }]);
    const findManyMessages = vi.fn(async () => [
      {
        id: "msg-2",
        threadId: "thread-1",
        blocks: [
          {
            kind: "ask",
            approvalEffectId: "eff-2",
            computerProposal: true,
            text: "Clicca su Invia",
            status: "pending",
            actions: [
              { id: "allow", label: "Confirm" },
              { id: "deny", label: "Stop" },
            ],
          },
        ],
      },
    ]);
    const prisma = {
      run: { findMany: findManyRuns },
      message: { findMany: findManyMessages },
    } as unknown as Parameters<typeof loadPendingComputerProposal>[0];

    expect(
      await loadPendingComputerProposal(
        prisma,
        { botId: "bot-1", spaceId: "space-1", viewerId: "user-1" },
        { SECONDFIRE_PILOT: "1", SECONDFIRE_COMPUTER_LAB: "0" },
      ),
    ).toBeUndefined();
    expect(findManyRuns).not.toHaveBeenCalled();

    const loaded = await loadPendingComputerProposal(
      prisma,
      { botId: "bot-1", spaceId: "space-1", viewerId: "user-1" },
      freefallEnv,
    );
    expect(loaded).toEqual({
      approvalEffectId: "eff-2",
      runId: "run-1",
      threadId: "thread-1",
      messageId: "msg-2",
      text: "Clicca su Invia",
    });
  });

  it("exposes pendingProposal on remote computer status only when Freefall is enabled", () => {
    const pendingProposal = {
      approvalEffectId: "eff-1",
      runId: "run-1",
      threadId: "thread-1",
      messageId: "msg-1",
      text: "Apri la pagina example.com",
    };

    process.env.SECONDFIRE_PILOT = "1";
    process.env.SECONDFIRE_COMPUTER_LAB = "1";
    expect(
      toComputerStatus(
        "bot-1",
        baseComputer,
        { busyBotName: "Bot", takeoverRequested: false, pendingProposal },
        false,
        "user-1",
      ).pendingProposal,
    ).toEqual(pendingProposal);

    // Included on desktop bot computers too.
    expect(
      toComputerStatus(
        "bot-1",
        { ...baseComputer, kind: "desktop" },
        { busyBotName: null, takeoverRequested: false, pendingProposal },
        false,
        "user-1",
      ).pendingProposal,
    ).toEqual(pendingProposal);

    // Excluded when computer provider is unavailable ("none").
    expect(
      toComputerStatus(
        "bot-1",
        { ...baseComputer, kind: "none" },
        { busyBotName: null, takeoverRequested: false, pendingProposal },
        false,
        "user-1",
      ).pendingProposal,
    ).toBeUndefined();

    // Excluded when Freefall is off.
    process.env.SECONDFIRE_COMPUTER_LAB = "0";
    expect(
      toComputerStatus(
        "bot-1",
        baseComputer,
        { busyBotName: null, takeoverRequested: false, pendingProposal },
        false,
        "user-1",
      ).pendingProposal,
    ).toBeUndefined();
  });
});
