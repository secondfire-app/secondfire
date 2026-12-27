import { afterEach, expect, it, vi } from "vitest";
import { phoneReviewer } from "./secondfire-review.js";

afterEach(() => vi.unstubAllEnvs());
it.each(["deployment", "organization", "credits", "api_key"])(
  "isolates reviews from %s defaults and voice decisions",
  async (billing) => {
    vi.stubEnv("KOALA_PILOT", "0");
    const run = vi.fn(async function* () {
      yield { type: "done", text: "unclear" };
    });
    const review = phoneReviewer(
      {} as never,
      () =>
        ({
          runtime: { run },
          resolveModel: async () => ({
            provider: "fake",
            id: "choice",
            billing,
            connectionId: "personal",
          }),
        }) as never,
    );
    const input = {
      kind: "consent" as const,
      question: "Giovedì alle dieci?",
      answer: "No, assolutamente no",
    };
    const result = await review(
      { userId: "owner", spaceId: "test", threadId: "thread", botId: "bot" },
      input,
      new AbortController().signal,
    );
    if (billing !== "api_key") {
      expect(run).not.toHaveBeenCalled();
      expect(result).toBe("");
      return;
    }
    expect(result).toBe("unclear");
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        tools: [],
        history: [],
        prompt: JSON.stringify(input),
        model: expect.objectContaining({ fixedPersonalConnection: true, id: "choice" }),
      }),
      expect.anything(),
    );
  },
);
