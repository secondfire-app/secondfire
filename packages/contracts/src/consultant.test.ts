import { describe, expect, it } from "vitest";
import {
  ConsultantCommentText,
  ConsultantDocumentSchema,
  ConsultantRegistrationSchema,
} from "./consultant.js";
import { SharedPageSchema } from "./artifacts/pages.js";

describe("consultant public contracts", () => {
  it("accepts plain text and bounds human comments", () => {
    expect(ConsultantCommentText.parse(" <b>question</b> ")).toBe("<b>question</b>");
    expect(ConsultantCommentText.safeParse(" ").success).toBe(false);
    expect(ConsultantCommentText.safeParse("a".repeat(4001)).success).toBe(false);
  });
  it("refuses internal source and version history in the read response", () => {
    expect(
      SharedPageSchema.safeParse({
        title: "Test",
        code: "compiled",
        version: 1,
        updatedAt: "2026-11-15T00:00:00Z",
        source: "secret",
      }).success,
    ).toBe(false);
    expect(ConsultantDocumentSchema.safeParse({ email: "other@example.test" }).success).toBe(false);
  });
  it("requires a valid token for registration", () => {
    expect(
      ConsultantRegistrationSchema.safeParse({
        email: "invented@example.test",
        name: "Invented",
        password: "invented-password",
      }).success,
    ).toBe(false);
  });
});
