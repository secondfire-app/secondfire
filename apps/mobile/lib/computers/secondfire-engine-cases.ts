import type { ComputerStatus } from "@secondfire/contracts";
import { act } from "react";
import type { Mock } from "vitest";
import { expect, it, vi } from "vitest";

type Harness = {
  rpc: Mock;
  render(): Promise<HTMLElement>;
  settle(): Promise<void>;
  status: ComputerStatus;
  buttonByLabel(view: HTMLElement, label: string): HTMLButtonElement | undefined;
};

export function enginePhoneCases({ rpc, render, settle, status, buttonByLabel }: Harness) {
  function phone(update: Partial<ComputerStatus> = {}, duration = 60_000) {
    const proposal = {
      approvalEffectId: "engine-effect",
      messageId: "question",
      threadId: "thread",
      runId: "work",
      text: "Open this document?",
      detail: "Officina Luna\nD14\nhttps://records.example.test\nApri scheda D14",
      engineExpiresAt: Date.now() + duration,
    };
    let current: ComputerStatus = {
      ...status,
      mode: "dedicated",
      pendingProposal: proposal,
      controlHolder: "bot",
      controlBotId: null,
      busyBotName: "Ada",
      ...update,
    };
    const answers: unknown[] = [];
    rpc.mockImplementation(async (method: string, input: unknown) => {
      if (method === "computer/status" || method === "computer/boot") return current;
      if (method === "computer/screenUrl")
        return { url: "https://api.example.test/novnc/session/view/demo/embed.html" };
      if (method === "threads/answer") {
        answers.push(input);
        return { ok: true };
      }
      return {};
    });
    return {
      answers,
      proposal,
      result(freefallStatus: ComputerStatus["freefallStatus"]) {
        current = { ...current, pendingProposal: undefined, freefallStatus };
      },
    };
  }

  it("shows a single saved login for an open page and stops it on the phone", async () => {
    const { answers, proposal } = phone();
    proposal.text = "Sign in to the site?";
    Object.assign(proposal, { loginUsername: "test@example.test" });
    proposal.detail = "https://login.example.test/session\nTest account\n••••\nAccedi\nDemo";
    const view = await render();
    for (const value of proposal.detail.replace("••••", "test@example.test").split("\n"))
      expect(view.textContent).toContain(value);
    expect(buttonByLabel(view, "Sign in")).toBeDefined();
    expect(view.textContent).not.toContain("Always allow");
    await act(async () => buttonByLabel(view, "Stop")!.click());
    await settle();
    expect(answers).toEqual([
      expect.objectContaining({ approvalEffectId: proposal.approvalEffectId, answer: "deny" }),
    ]);
  });

  it("explains a team restriction instead of showing the old proposal", async () => {
    const { answers, proposal } = phone({
      mode: "team",
      controlBotId: "other",
      controlledByOther: true,
      freefallUnavailable: "private_required",
    });
    const view = await render();
    expect(view.textContent).toContain("Private per bot");
    expect(view.textContent).not.toContain(proposal.text);
    expect(view.textContent).not.toContain("Officina Luna");
    expect(buttonByLabel(view, "Confirm")).toBeUndefined();
    expect(answers).toEqual([]);
  });

  it.each(["allow", "deny"] as const)(
    "sends one %s for the exact engine effect, never a screen command",
    async (answer) => {
      const { answers, proposal } = phone();
      const detail =
        "Officina Luna\nDocument D14\nhttps://records.example.test\nButton “Apri scheda D14”";
      const view = await render();
      expect(view.textContent).toContain(detail);
      if (answer === "deny") {
        await act(async () =>
          view.querySelector<HTMLButtonElement>('[aria-label="Open computer"]')!.click(),
        );
        await settle();
        expect(view.querySelector("section")?.textContent).toContain(detail);
      }
      const button = buttonByLabel(view, answer === "allow" ? "Confirm" : "Stop")!;
      expect(view.textContent).not.toContain("Always allow");
      await act(async () => {
        button.click();
        button.click();
      });
      await settle();
      expect(answers).toEqual([
        {
          botId: status.botId,
          runId: proposal.runId,
          expectedThreadId: proposal.threadId,
          messageId: proposal.messageId,
          approvalEffectId: proposal.approvalEffectId,
          answer,
        },
      ]);
      expect(buttonByLabel(view, "Confirm")).toBeUndefined();
      expect(buttonByLabel(view, "Stop")).toBeUndefined();
      expect(view.textContent).not.toContain("opened and verified");
      expect(rpc.mock.calls.some(([method]) => method === "computer/confirmCommand")).toBe(false);
    },
  );

  it.each(["verified", "uncertain", "stopped"] as const)(
    "replaces the engine card with the server's %s result",
    async (state) => {
      const { result, proposal } = phone();
      const view = await render();
      const text = {
        verified: "opened and verified.",
        stopped: "Action stopped.",
        uncertain: "Result uncertain.",
      }[state];
      result({
        effectId: proposal.approvalEffectId,
        state,
        record: "D14",
        company: "Officina Luna",
      });
      await act(async () => buttonByLabel(view, "Confirm")!.click());
      await settle();
      expect(view.textContent).toContain(text);
      expect(buttonByLabel(view, "Confirm")).toBeUndefined();
    },
  );

  it("withdraws an expired engine answer even when the previous screen is still visible", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
    try {
      const { answers } = phone({}, 40);
      const view = await render();
      expect(buttonByLabel(view, "Confirm")).toBeDefined();
      await act(async () => vi.advanceTimersByTimeAsync(41).then(() => undefined));
      expect(buttonByLabel(view, "Confirm")).toBeUndefined();
      expect(view.textContent).toContain("Proposal expired.");
      expect(answers).toEqual([]);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { controlBotId: "other" },
    { controlledByOther: true },
    { takeoverRequested: true },
    { runsOnUserMachine: true },
  ])(
    "suppresses the entire managed disclosure on a conflicting control state %o",
    async (state) => {
      phone(state);
      const view = await render();
      expect(view.textContent).not.toContain("Officina Luna");
      expect(buttonByLabel(view, "Confirm")).toBeUndefined();
    },
  );
}
