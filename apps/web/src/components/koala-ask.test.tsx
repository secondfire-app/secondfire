// @vitest-environment jsdom
import { i18n } from "@lingui/core";
import { act } from "react";
import type { Root } from "react-dom/client";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KoalaAskHead, koalaAskMarks, koalaAskOrder } from "./koala-ask";

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  i18n.load("en", {});
  i18n.activate("en");
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const approval = {
  kind: "ask" as const,
  text: "Send the reminder?",
  approvalEffectId: "effect-1",
  actions: [
    { id: "allow", label: "Allow" },
    { id: "always", label: "Always allow" },
    { id: "deny", label: "Deny" },
  ],
};
const question = { kind: "ask" as const, text: "Which city?" };
const bot = { name: "Amministrazione", color: "#2a92fe" };

describe("a request for a yes", () => {
  it("draws the no before the yes and anything else after them", () => {
    expect(koalaAskOrder(approval.actions).map((action) => action.id)).toEqual([
      "deny",
      "allow",
      "always",
    ]);
    // Without both a yes and a no the request keeps the order it came with.
    const choices = [{ id: "rome" }, { id: "allow" }];
    expect(koalaAskOrder(choices)).toBe(choices);
  });
  it("marks only a request that is answered with a yes or a no", () => {
    expect(koalaAskMarks(approval)).toEqual({ "data-koala-ask": "approval" });
    expect(koalaAskMarks(question)).toEqual({});
  });
  it("says who asks, with the agent's koala", async () => {
    await act(async () => root.render(<KoalaAskHead block={approval} botId="b1" bot={bot} />));
    const head = host.querySelector("[data-koala-ask-head]")!;
    expect(head.textContent).toBe("Amministrazione asks for your yes");
    expect(head.querySelector("svg.koala-ask-koala")).not.toBeNull();
  });
  it("adds nothing to a question with choices, or when the agent is not known", async () => {
    await act(async () => root.render(<KoalaAskHead block={question} botId="b1" bot={bot} />));
    expect(host.innerHTML).toBe("");
    await act(async () =>
      root.render(<KoalaAskHead block={approval} botId="b1" bot={undefined} />),
    );
    expect(host.innerHTML).toBe("");
  });
});
