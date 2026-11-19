import { chatAppAskText } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import { koalaApprovalChannel, parseKoalaApprovalReply } from "./koala-approval-replies.js";

const id = `kp_${"a1".repeat(16)}`;

describe("Koala: answers to an approval from a chat app or an email", () => {
  it("reads «sì kp_…» and «no kp_…» on the first line, nothing else", () => {
    expect(parseKoalaApprovalReply(`sì ${id}`)).toEqual({ decision: "allow", pendingId: id });
    expect(parseKoalaApprovalReply(`Si, ${id.toUpperCase()}\n\n> Il messaggio di prima`)).toEqual({
      decision: "allow",
      pendingId: id,
    });
    expect(parseKoalaApprovalReply(`no ${id}.`)).toEqual({ decision: "deny", pendingId: id });
    expect(parseKoalaApprovalReply(`va bene ${id}`)).toBeUndefined();
    expect(parseKoalaApprovalReply(`sì, manda pure ${id}`)).toBeUndefined();
    expect(parseKoalaApprovalReply("sì kp_123")).toBeUndefined();
  });
  it("names the channel the answer came through", () => {
    expect(koalaApprovalChannel("whatsapp")).toBe("whatsapp");
    expect(koalaApprovalChannel("telegram")).toBe("telegram");
    expect(koalaApprovalChannel("imessage")).toBe("chat");
  });
  it("writes the code in the card a chat app gets", () => {
    const text = chatAppAskText({
      kind: "ask",
      text: "Inviare l'email al cliente?",
      approvalEffectId: "effect-1",
      koalaPendingId: id,
      status: "pending",
      actions: [
        { id: "allow", label: "Allow once" },
        { id: "deny", label: "Deny" },
      ],
    });
    expect(text).toContain(`«sì ${id}»`);
    expect(text).toContain(`«no ${id}»`);
  });
});
