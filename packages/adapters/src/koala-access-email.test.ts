import { KoalaEmailDraftInputSchema, MessageBlock } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { koalaEmailDraftTools } from "./koala-access-email.js";
import { redactBlocks } from "./runs/assembly/run-messages.js";

vi.mock("./runs/assembly/run-messages.js", async (original) => ({
  ...(await original<typeof import("./runs/assembly/run-messages.js")>()),
  publishMessage: vi.fn(async () => ({ id: "draft-message" })),
}));

describe("Koala draft email, without sending", () => {
  it("publishes a validated text fallback plus card data and never touches a mailbox", async () => {
    const { publishMessage } = await import("./runs/assembly/run-messages.js");
    const send = vi.fn();
    const ctx = {
      deps: { email: { send } },
      run: { id: "run", botId: "bot" },
      bot: { name: "Legal" },
      secrets: [],
    };
    const finish = vi.fn(async (value) => value);
    const args = { to: ["client@example.test"], subject: "Agreement", body: "Here is the draft." };
    const result = await koalaEmailDraftTools.koala_prepare_email!(
      ctx as never,
      { args, effectKey: "draft-call", finish } as never,
    );
    expect(result).toEqual({ draft: true, sent: false, messageId: "draft-message" });
    expect(send).not.toHaveBeenCalled();
    const block = vi.mocked(publishMessage).mock.calls.at(-1)![3][0]!;
    expect(MessageBlock.parse(block)).toMatchObject({
      kind: "text",
      text: expect.stringContaining("Here is the draft."),
      koalaEmailDraft: { ...args, botName: "Legal" },
    });
  });
  it("redacts the text and structured card together", () => {
    const [block] = redactBlocks(
      [
        {
          kind: "text",
          text: "secret-value",
          koalaEmailDraft: {
            to: [],
            subject: "secret-value",
            body: "secret-value",
            botName: "Legal",
          },
        },
      ],
      ["secret-value"],
    );
    expect(JSON.stringify(block)).not.toContain("secret-value");
    expect(MessageBlock.parse(block)).toMatchObject({
      kind: "text",
      koalaEmailDraft: { botName: "Legal" },
    });
  });
  it("rejects header injection, too many recipients and extra action fields", () => {
    for (const input of [
      { to: ["ok@example.test\r\nBcc: hidden@example.test"], subject: "Draft", body: "Body" },
      { to: Array.from({ length: 21 }, () => "ok@example.test"), subject: "Draft", body: "Body" },
      { to: [], subject: "Draft\nBcc: hidden@example.test", body: "Body" },
      { to: [], subject: "Draft", body: "Body", send: true },
    ])
      expect(KoalaEmailDraftInputSchema.safeParse(input).success).toBe(false);
  });
});
