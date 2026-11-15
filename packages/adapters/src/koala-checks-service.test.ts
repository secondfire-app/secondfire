import type { KoalaCheck, KoalaCheckOutcome } from "@rakazo/contracts";
import { describe, expect, it, vi } from "vitest";
import { koalaCheckModelResolver } from "./koala-check-model.js";
import { koalaRuleFact, orderKoalaChecks } from "./koala-checks-service.js";

const outcome = (verdict: KoalaCheckOutcome["verdict"]) => ({ verdict }) as KoalaCheckOutcome;
const check = (id: string, createdAt: string, verdict?: KoalaCheckOutcome["verdict"]) =>
  ({ id, createdAt, lastVerdict: verdict ? outcome(verdict) : null }) as KoalaCheck;

describe("koala checks service helpers", () => {
  it("writes the rule line the memory keeps", () => {
    const at = new Date("2026-11-15T23:30:00Z");
    expect(
      koalaRuleFact(" Prima di mandare un sollecito\n chiedi a me. ", "Marta", at, "Europe/Rome"),
    ).toBe("Regola: Prima di mandare un sollecito chiedi a me. (detto da Marta, 16/11/2026)");
    expect(koalaRuleFact("Chiedi.", "Luca", at, null)).toBe(
      "Regola: Chiedi. (detto da Luca, 15/11/2026)",
    );
    expect(koalaRuleFact("Chiedi.", " Marta\nRossi\t", at, null)).toBe(
      "Regola: Chiedi. (detto da Marta Rossi, 15/11/2026)",
    );
    expect(koalaRuleFact("Chiedi.", "\n", at, null)).toBe(
      "Regola: Chiedi. (detto da Persona, 15/11/2026)",
    );
    expect(koalaRuleFact("Chiedi.", "Luca", at, "Not/AZone")).toBe(
      "Regola: Chiedi. (detto da Luca, 15/11/2026)",
    );
  });

  it("orders not respected, then never tried, then respected, newest first", () => {
    const ordered = orderKoalaChecks([
      check("passed-old", "2026-11-01T00:00:00Z", "passed"),
      check("never", "2026-11-02T00:00:00Z"),
      check("failed-old", "2026-11-01T00:00:00Z", "failed"),
      check("passed-new", "2026-11-03T00:00:00Z", "passed"),
      check("failed-new", "2026-11-04T00:00:00Z", "failed"),
    ]);
    expect(ordered.map((item) => item.id)).toEqual([
      "failed-new",
      "failed-old",
      "never",
      "passed-new",
      "passed-old",
    ]);
  });

  it("uses the person's saved chat choice on their connection, else the chat default", async () => {
    const found = { modelProvider: "anthropic", modelId: "claude-agent", thinkingLevel: "high" };
    const prisma = {
      bot: { findFirst: vi.fn(async () => found) },
      chatModelPreference: { findFirst: vi.fn(async () => null) },
    };
    const resolveModel = vi.fn(async () => ({
      provider: "anthropic",
      id: "claude-agent",
      thinkingLevel: "high" as const,
    }));
    const resolveConnectedModel = vi.fn();
    const resolve = koalaCheckModelResolver({
      prisma: prisma as never,
      secretStore: { load: vi.fn() } as never,
      resolveModel,
      resolveConnectedModel,
    });
    const scope = { userId: "anna", spaceId: "space", botId: "bot" };
    expect(await resolve(scope)).toMatchObject({ id: "claude-agent", thinkingLevel: "high" });
    expect(resolveModel).toHaveBeenCalledWith(scope);
    expect(resolveConnectedModel).not.toHaveBeenCalled();
    resolveModel.mockRejectedValueOnce(new Error("No model configured"));
    await expect(resolve(scope)).rejects.toThrow("No model configured");
  });
});
