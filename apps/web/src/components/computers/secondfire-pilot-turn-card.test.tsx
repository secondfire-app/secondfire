// @vitest-environment jsdom
import type { MessageBlock } from "@secondfire/contracts";
import { act } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createQueryRoot } from "../../lib/query/query-root.test-support";
import { rpc } from "../../lib/query/rpc";
import { MessageView } from "../../pages/shell/chat/message-view";

let host: HTMLDivElement;
let root: ReturnType<typeof createQueryRoot>;
let onReleaseComputer: ReturnType<typeof vi.fn<(...sent: unknown[]) => Promise<undefined>>>;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ json: { image: "data:image/png;base64,AA==" } })),
  );
  onReleaseComputer = vi.fn(async () => undefined);
  host = document.createElement("div");
  document.body.append(host);
  root = createQueryRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const ask = {
  kind: "ask",
  text: "Let Pilot do this in its own browser?",
  status: "pending",
  approvalEffectId: "effect",
  pilotSignIn: { site: "https://posta.example" },
  actions: [
    { id: "allow", label: "Allow" },
    { id: "deny", label: "Deny" },
  ],
} satisfies MessageBlock;

const show = (block: MessageBlock) =>
  act(async () =>
    root.render(
      <MessageView
        rpc={rpc}
        artifactTarget={{ botId: "bot-1" }}
        canAnswer
        canDismiss={false}
        message={{
          id: "message",
          threadId: "thread",
          botId: "bot-1",
          runId: "run-1",
          seq: 1,
          role: "bot",
          createdAt: "2026-01-01T10:18:00Z",
          blocks: [block],
        }}
        onAnswer={vi.fn()}
        onOpenBot={vi.fn()}
        onOpenPeerMessages={vi.fn()}
        peerBot={() => undefined}
        onRefresh={vi.fn()}
        onBotChanged={vi.fn()}
        onAddRoutine={vi.fn()}
        voiceReady={false}
        speaking={false}
        callHoldsSpeaker={false}
        onSpeak={vi.fn()}
        onOpenComputer={vi.fn()}
        onReleaseComputer={onReleaseComputer}
        showToolActivity={false}
        onReply={vi.fn()}
        onMarkUnread={vi.fn()}
        onReact={vi.fn()}
      />,
    ),
  );

it("asks the person to sign in with the card of any request for help, without showing the page", async () => {
  await show(ask);
  expect(host.textContent).toContain("Sign in to posta.example, then press “I’m done”.");
  expect(host.textContent).not.toContain("Let Pilot do this");
  const buttons = [...host.querySelectorAll("button")];
  const labels = buttons.map((item) => item.textContent);
  expect(labels).toEqual(expect.arrayContaining(["Skip", "I’m done", "Take control"]));
  expect(labels).not.toContain("Allow");
  // The person may be typing a password on it.
  expect(host.querySelector("img")).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  await act(async () => buttons.find((item) => item.textContent === "I’m done")!.click());
  expect(onReleaseComputer).toHaveBeenCalledWith("bot-1", "run-1", "done");
});

it("says how it ended, and why when time ran out or the site asked again", async () => {
  const answered = { ...ask, status: "answered" as const };
  const card = () => host.querySelector('[data-testid="computer-card-toggle"]')?.textContent;
  const note = () => host.querySelector('[data-testid="pilot-turn-note"]')?.textContent;
  await show({ ...answered, answer: "allow" });
  expect([card(), note()]).toEqual([expect.stringContaining("Done"), undefined]);
  await show({ ...answered, answer: "deny" });
  expect([card(), note()]).toEqual([expect.stringContaining("Skipped"), undefined]);
  const late = { ...answered, answer: "deny", expired: true as const };
  await show(late);
  expect(card()).toContain("Expired");
  // Nobody calls it closed before it is.
  expect(note()).toBe("Ten minutes went by. To try again, ask the bot again.");
  await show({ ...late, pilotSignIn: { ...ask.pilotSignIn, closed: true } });
  expect(note()).toMatch(/^Ten minutes went by and Pilot's browser was closed\./);
  await show({ ...answered, answer: "allow", pilotSignIn: { ...ask.pilotSignIn, again: true } });
  expect(note()).toBe("posta.example still asks to sign in. Pilot has stopped.");
});
