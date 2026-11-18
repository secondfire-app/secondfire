import { UNAVAILABLE_SUBSCRIPTION_MESSAGE } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { normalizeRunError, userRunError } from "./runs/run-error.js";

describe("retired Claude connection recovery", () => {
  it.each(["new", "resumed"])("keeps recovery advice for a %s conversation", (kind) => {
    const failure = userRunError(new Error(UNAVAILABLE_SUBSCRIPTION_MESSAGE));
    const persisted =
      kind === "resumed" ? JSON.parse(JSON.stringify({ error: failure })).error : failure;
    const result = normalizeRunError(persisted, (message) => message);
    expect(result.summary).toBe(UNAVAILABLE_SUBSCRIPTION_MESSAGE);
    expect(result.recovery).toBe("connection");
    expect(JSON.stringify(result)).not.toContain("sk-ant-oat");
  });
});
