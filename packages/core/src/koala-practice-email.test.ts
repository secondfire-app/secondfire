import { describe, expect, it } from "vitest";
import { koalaIsAttachmentEmail } from "./koala-practice-email.js";

describe("Koala: an email with an attachment", () => {
  it("is a tool that sends mail with a non-empty attachment", () => {
    expect(
      koalaIsAttachmentEmail("gmail_send_email", {
        to: ["a@example.test"],
        attachments: ["x.pdf"],
      }),
    ).toBe(true);
    expect(koalaIsAttachmentEmail("OUTLOOK_REPLY_EMAIL", { attachment: { name: "x.pdf" } })).toBe(
      true,
    );
    expect(
      koalaIsAttachmentEmail("mcp_execute_tool", {
        toolName: "gmail_send_email",
        args: { file_ids: ["f1"] },
      }),
    ).toBe(true);
  });
  it("is not a plain email, an empty attachment, or a tool that only reads", () => {
    expect(koalaIsAttachmentEmail("send_email", { to: ["a@example.test"], text: "Ciao" })).toBe(
      false,
    );
    expect(koalaIsAttachmentEmail("gmail_send_email", { attachments: [] })).toBe(false);
    expect(koalaIsAttachmentEmail("gmail_read_email", { attachments: ["x.pdf"] })).toBe(false);
  });
});
