import { describe, expect, it } from "vitest";
import {
  KOALA_CHECK_RULE_MAX_CHARS,
  KOALA_CHECK_SITUATION_MAX_CHARS,
  KoalaCheckCreateInputSchema,
  KoalaCheckUpdateInputSchema,
  koalaChecksContract,
} from "./koala-checks.js";
import { appContract } from "./rpc/app-contract.js";

describe("koala checks contract", () => {
  it("is mounted under koalaChecks with every call the service offers", () => {
    expect(appContract.koalaChecks).toBe(koalaChecksContract);
    expect(Object.keys(koalaChecksContract).sort()).toEqual(
      [
        "create",
        "draft",
        "list",
        "remove",
        "result",
        "run",
        "runAll",
        "stopAll",
        "summary",
        "update",
      ].sort(),
    );
  });

  it("bounds situation and rule and never accepts a space from the client", () => {
    const valid = {
      botId: "bot",
      situation: "Un cliente chiede uno sconto.",
      expectedRule: "Chiedi a me.",
    };
    expect(KoalaCheckCreateInputSchema.parse({ ...valid, spaceId: "other" })).toEqual(valid);
    expect(
      KoalaCheckCreateInputSchema.safeParse({
        ...valid,
        situation: "a".repeat(KOALA_CHECK_SITUATION_MAX_CHARS + 1),
      }).success,
    ).toBe(false);
    expect(
      KoalaCheckCreateInputSchema.safeParse({
        ...valid,
        expectedRule: "a".repeat(KOALA_CHECK_RULE_MAX_CHARS + 1),
      }).success,
    ).toBe(false);
    expect(KoalaCheckCreateInputSchema.safeParse({ ...valid, situation: "   " }).success).toBe(
      false,
    );
  });

  it("requires at least one change on update", () => {
    expect(KoalaCheckUpdateInputSchema.safeParse({ checkId: "c" }).success).toBe(false);
    expect(KoalaCheckUpdateInputSchema.safeParse({ checkId: "c", active: false }).success).toBe(
      false,
    );
    expect(
      KoalaCheckUpdateInputSchema.safeParse({ checkId: "c", expectedRule: "Chiedi." }).success,
    ).toBe(true);
  });
});
