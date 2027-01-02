import type { Usage } from "@earendil-works/pi-ai";
import { describe, expect, it, vi } from "vitest";
import { resolveRuntimeModel } from "../pi-runtime-models.js";
import { normalizePiUsage } from "../usage/pi-usage.js";

const WRITE_AT = Date.UTC(2027, 0, 12);
const CARDS = [
  ["gemini-4-hydrogen", 1.5, 7.5, 0.075],
  ["gemini-helium", 1.5, 7.5, 0.075],
  ["gemini-4-neon", 3, 15, 0.15],
  ["gemini-4-carbon", 4, 20, 0.2],
  ["gemini-4-argon", 4, 20, 0.2],
] as const;

function card(provider: string, id: string) {
  const model = resolveRuntimeModel({ provider, id }).model;
  expect(model, `${provider}/${id}`).toBeDefined();
  return model!;
}

function call(
  model: NonNullable<ReturnType<typeof card>>,
  input: number,
  cacheRead: number,
  output: number,
  cacheWrite = 0,
  total = 0,
) {
  const reported = new Set<"cacheReadTokens" | "cacheWriteTokens" | "outputTokens">();
  if (cacheRead === 0) reported.add("cacheReadTokens");
  if (output === 0) reported.add("outputTokens");
  const usage: Partial<Usage> = {
    input,
    output,
    cacheRead,
    cacheWrite,
    totalTokens: input + output + cacheRead + cacheWrite,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total },
  };
  return normalizePiUsage(usage, model, reported);
}

const VERTEX_WRITE = new Set(["gemini-4-hydrogen", "gemini-helium", "gemini-4-neon"]);

describe("Gemini 4 cache writes", () => {
  it("bills Google writes at 1.25× input from January 12 and leaves the other rates", () => {
    const clock = vi.spyOn(Date, "now");
    try {
      for (const [id, input, output, cacheRead] of CARDS) {
        const model = card("google", id);
        clock.mockReturnValue(WRITE_AT - 1);
        expect(model.cost).toMatchObject({ input, output, cacheRead, cacheWrite: 0 });
        clock.mockReturnValue(WRITE_AT);
        expect(model.cost).toMatchObject({
          input,
          output,
          cacheRead,
          cacheWrite: input * 1.25,
        });
      }
    } finally {
      clock.mockRestore();
    }
  });

  it("bills Vertex writes at 1.25× input only for Hydrogen, Helium, and Neon", () => {
    const clock = vi.spyOn(Date, "now");
    try {
      for (const [id, input, output, cacheRead] of CARDS) {
        const model = card("google-vertex", id);
        clock.mockReturnValue(WRITE_AT - 1);
        expect(model.cost).toMatchObject({ input, output, cacheRead, cacheWrite: 0 });
        clock.mockReturnValue(WRITE_AT);
        expect(model.cost).toMatchObject({
          input,
          output,
          cacheRead,
          cacheWrite: VERTEX_WRITE.has(id) ? input * 1.25 : 0,
        });
      }
    } finally {
      clock.mockRestore();
    }
  });

  it("counts a Gemini 4 write once and keeps short prompts and cache reads at their own rates", () => {
    const model = card("google", "gemini-4-hydrogen");
    const vertex = card("google-vertex", "gemini-4-hydrogen");
    const clock = vi.spyOn(Date, "now");
    try {
      clock.mockReturnValue(WRITE_AT - 1);
      const beforeTotal = (10_000 * 1.5 + 100 * 7.5) / 1_000_000;
      const before = call(model, 10_000, 0, 100, 0, beforeTotal);
      expect(before).toMatchObject({
        inputTokens: 10_000,
        cacheReadTokens: 0,
        cacheWriteTokens: null,
      });
      expect(before.costUsd).toBeCloseTo(beforeTotal, 12);

      clock.mockReturnValue(WRITE_AT);
      const written = call(model, 10_000, 0, 100, 0, 0);
      expect(written).toMatchObject({
        inputTokens: 2_050,
        cacheReadTokens: 0,
        cacheWriteTokens: 7_950,
      });
      expect(written.costUsd).toBeCloseTo(
        (2_050 * 1.5 + 7_950 * 1.5 * 1.25 + 100 * 7.5) / 1_000_000,
        12,
      );
      expect(written.pricingSnapshot).toMatchObject({
        input: 1.5,
        output: 7.5,
        cacheRead: 0.075,
        cacheWrite: 1.875,
      });
      expect((written.inputTokens ?? 0) + (written.cacheWriteTokens ?? 0)).toBe(10_000);

      const short = call(vertex, 3_000, 0, 100);
      expect(short).toMatchObject({ inputTokens: 3_000, cacheWriteTokens: 0 });
      expect(short.costUsd).toBeCloseTo((3_000 * 1.5 + 100 * 7.5) / 1_000_000, 12);

      const read = call(model, 2_000, 10_000, 100);
      expect(read).toMatchObject({
        inputTokens: 2_000,
        cacheReadTokens: 10_000,
        cacheWriteTokens: 0,
      });
      expect(read.costUsd).toBeCloseTo((2_000 * 1.5 + 10_000 * 0.075 + 100 * 7.5) / 1_000_000, 12);
      expect(
        (read.inputTokens ?? 0) + (read.cacheReadTokens ?? 0) + (read.cacheWriteTokens ?? 0),
      ).toBe(12_000);

      const extended = call(model, 3_200, 10_000, 0);
      expect(extended).toMatchObject({
        inputTokens: 2_050,
        cacheReadTokens: 10_000,
        cacheWriteTokens: 1_150,
      });
      expect(extended.costUsd).toBeCloseTo(
        (2_050 * 1.5 + 1_150 * 1.5 * 1.25 + 10_000 * 0.075) / 1_000_000,
        12,
      );

      const itemized = call(model, 10_000, 0, 100, 80, 0.42);
      expect(itemized).toMatchObject({
        inputTokens: 10_000,
        cacheWriteTokens: 80,
        costUsd: 0.42,
      });
    } finally {
      clock.mockRestore();
    }
  });

  it("prices a write from the input rate when the card was copied before January 12", () => {
    const clock = vi.spyOn(Date, "now");
    try {
      clock.mockReturnValue(WRITE_AT - 1_000);
      const live = card("google", "gemini-4-hydrogen");
      const copied = { ...live, cost: { ...live.cost } };
      expect(copied.cost.cacheWrite).toBe(0);
      clock.mockReturnValue(WRITE_AT);
      const priced = call(copied, 10_000, 0, 100, 0, 0);
      expect(priced).toMatchObject({
        inputTokens: 2_050,
        cacheReadTokens: 0,
        cacheWriteTokens: 7_950,
      });
      expect(priced.costUsd).toBeCloseTo(
        (2_050 * 1.5 + 7_950 * 1.5 * 1.25 + 100 * 7.5) / 1_000_000,
        12,
      );
      expect(priced.pricingSnapshot).toMatchObject({
        input: 1.5,
        output: 7.5,
        cacheRead: 0.075,
        cacheWrite: 1.875,
      });
    } finally {
      clock.mockRestore();
    }
  });

  it("leaves Vertex Carbon tokens in the input price", () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(WRITE_AT);
    try {
      const carbon = card("google-vertex", "gemini-4-carbon");
      const total = (10_000 * 4 + 100 * 20) / 1_000_000;
      const priced = call(carbon, 10_000, 0, 100, 0, total);
      expect(priced).toMatchObject({ inputTokens: 10_000, cacheWriteTokens: null });
      expect(priced.costUsd).toBeCloseTo(total, 12);
      expect(priced.pricingSnapshot).toMatchObject({ input: 4, cacheWrite: 0 });
    } finally {
      clock.mockRestore();
    }
  });

  it("does not change other models or a reseller copy of Gemini 4", () => {
    const clock = vi.spyOn(Date, "now").mockReturnValue(WRITE_AT);
    try {
      const flash = card("google", "gemini-3.5-flash");
      expect(flash.cost).toMatchObject({
        input: 1.5,
        output: 7.5,
        cacheRead: 0.15,
        cacheWrite: 0,
      });
      const flashTotal = (10_000 * 1.5 + 100 * 7.5) / 1_000_000;
      const priced = call(flash, 10_000, 0, 100, 0, flashTotal);
      expect(priced).toMatchObject({ inputTokens: 10_000, cacheWriteTokens: null });
      expect(priced.costUsd).toBeCloseTo(flashTotal, 12);
      expect(card("openrouter", "google/gemini-helium").cost.cacheWrite).toBe(0);
    } finally {
      clock.mockRestore();
    }
  });
});
