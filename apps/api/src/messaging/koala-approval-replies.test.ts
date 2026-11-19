import { chatAppAskText } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import { koalaApprovalChannel, parseKoalaApprovalReply } from "./koala-approval-replies.js";

const id = `kp_${"a1".repeat(16)}`;

describe("Koala: answers to an approval from a chat app or an email", () => {
  it("reads «sì 4KX9P2» and «no 4KX9P2» on the first line, nothing else", () => {
    expect(parseKoalaApprovalReply("sì 4kx9p2")).toEqual({ decision: "allow", code: "4KX9P2" });
    expect(parseKoalaApprovalReply("No, 4KX9P2.\n\n> la scheda di prima")).toEqual({
      decision: "deny",
      code: "4KX9P2",
    });
    // 0, O, 1, I and L are never in a code: a word that has them is not one.
    expect(parseKoalaApprovalReply("sì grazie")).toBeUndefined();
    expect(parseKoalaApprovalReply("sì domani")).toBeUndefined();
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
      koalaPendingCode: "4KX9P2",
      status: "pending",
      actions: [
        { id: "allow", label: "Allow once" },
        { id: "deny", label: "Deny" },
      ],
    });
    expect(text).toContain("«sì 4KX9P2»");
    expect(text).toContain("«no 4KX9P2»");
    expect(text).not.toContain(id);
  });
});
