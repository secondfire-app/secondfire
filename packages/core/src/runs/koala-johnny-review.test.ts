import { describe, expect, it } from "vitest";
import type { KoalaReviewTurn } from "./koala-johnny-review.js";
import {
  koalaReviewCannot,
  koalaReviewChatSummary,
  koalaReviewClip,
  koalaReviewPersonItalian,
  koalaReviewReadsEnglish,
  koalaReviewSignalLine,
  koalaReviewSignals,
  koalaReviewSteps,
  koalaReviewTurnLines,
} from "./koala-johnny-review.js";

const quietTurn: KoalaReviewTurn = {
  status: "completed",
  error: null,
  personLocale: "it",
  request: "Mi prepari il riepilogo delle fatture di ottobre?",
  replies: ["Ecco il riepilogo delle fatture di ottobre: sono 8, per 19.729,16 euro."],
  tools: [{ tool: "read_file", outcome: "succeeded" }],
  denied: [],
};

describe("Johnny's review signals (invented turns)", () => {
  it("finds nothing in a turn that went well", () => {
    expect(koalaReviewSignals(quietTurn)).toEqual([]);
  });

  it("names a failed turn with its error", () => {
    const signals = koalaReviewSignals({
      ...quietTurn,
      status: "failed",
      error: "Encrypted content could not be decrypted",
      replies: [],
    });
    expect(signals).toEqual([
      { code: "turn_failed", detail: "Encrypted content could not be decrypted" },
    ]);
  });

  it("keeps a tool's error and a refusal with its code and message", () => {
    const signals = koalaReviewSignals({
      ...quietTurn,
      tools: [
        { tool: "web_fetch", outcome: "error", error: "HTTP 403 dal sito" },
        {
          tool: "send_email",
          outcome: "error",
          error: "send_email is blocked in this space",
          refusal: "approval_denied",
        },
      ],
      denied: [{ tool: "send_email", reason: "rule" }],
    });
    expect(signals).toEqual([
      { code: "tool_error", tool: "web_fetch", detail: "HTTP 403 dal sito" },
      {
        code: "tool_refused",
        tool: "send_email",
        refusal: "approval_denied: rule",
        detail: "send_email is blocked in this space",
      },
    ]);
  });

  it("adds a refusal only the audit log kept", () => {
    expect(
      koalaReviewSignals({
        ...quietTurn,
        denied: [{ tool: "paid_request", reason: "spending_limit" }],
      }),
    ).toEqual([
      {
        code: "tool_refused",
        tool: "paid_request",
        refusal: "spending_limit",
        detail: "spending_limit",
      },
    ]);
  });

  it.each([
    "Non riesco ad aprire il file allegato.",
    "Purtroppo non posso inviare l'email.",
    "Il sistema non mi permette di accendere il computer.",
    "Sorry, I can't open that page.",
  ])("hears the agent say it cannot: %s", (reply) => {
    expect(koalaReviewSignals({ ...quietTurn, replies: [reply] })).toContainEqual({
      code: "agent_cannot",
      detail: reply,
    });
  });

  it("counts the same tool more than 3 times in one turn", () => {
    const tools = Array.from({ length: 4 }, () => ({
      tool: "web_search",
      outcome: "succeeded" as const,
    }));
    expect(koalaReviewSignals({ ...quietTurn, tools })).toEqual([
      { code: "tool_repeated", tool: "web_search", count: 4 },
    ]);
    expect(koalaReviewSignals({ ...quietTurn, tools: tools.slice(1) })).toEqual([]);
  });

  it("notices an English answer to an Italian person", () => {
    const reply = "Sure, here is the summary you asked for. The invoices are on the list.";
    expect(koalaReviewSignals({ ...quietTurn, replies: [reply] })).toEqual([
      { code: "english_reply", detail: reply },
    ]);
    // Without a chosen language the person's own words decide.
    expect(
      koalaReviewSignals({ ...quietTurn, personLocale: null, replies: [reply] }).map((s) => s.code),
    ).toEqual(["english_reply"]);
    // An English-speaking person may get English.
    expect(koalaReviewSignals({ ...quietTurn, personLocale: "en", replies: [reply] })).toEqual([]);
  });

  it("does not take a few English words in an Italian answer for English", () => {
    expect(
      koalaReviewReadsEnglish(
        "Ho aperto il file `report.pdf` e il link https://example.com/the/page",
      ),
    ).toBe(false);
    expect(koalaReviewPersonItalian(null, "ok")).toBe(false);
    expect(koalaReviewPersonItalian("it-IT", null)).toBe(true);
    expect(koalaReviewCannot("Tutto fatto, il file è pronto.")).toBeNull();
  });
});

describe("Johnny's review lines (invented turns)", () => {
  it("folds repeated steps and keeps the outcome of each", () => {
    expect(
      koalaReviewSteps([
        { tool: "web_fetch", outcome: "error", error: "HTTP 403" },
        { tool: "web_fetch", outcome: "error", error: "HTTP 403" },
        { tool: "send_email", outcome: "error", error: "bloccato", refusal: "approval_denied" },
        { tool: "ask_user", outcome: "paused" },
        { tool: "read_file", outcome: "succeeded" },
      ]),
    ).toEqual([
      "web_fetch: errore — HTTP 403 (×2)",
      "send_email: rifiutato (approval_denied) — bloccato",
      "ask_user: in attesa di una risposta",
      "read_file: ok",
    ]);
  });

  it("keeps a turn to a few short lines, whatever the chat holds", () => {
    const long = Array.from({ length: 200 }, (_, index) => `riga ${index}`).join("\n");
    const lines = koalaReviewTurnLines({
      turn: "Turno run_1",
      at: "09:12",
      signals: [
        { code: "turn_failed", detail: "errore inventato" },
        { code: "tool_refused", tool: "send_email", refusal: "approval_denied", detail: "no" },
      ],
      request: long,
      steps: Array.from({ length: 50 }, (_, index) => `strumento_${index}: ok`),
      replies: [long],
      error: "errore inventato",
    });
    expect(lines.length).toBeLessThanOrEqual(6);
    expect(lines[0]).toBe("- Turno run_1 · 09:12 · turno fallito, rifiuto");
    expect(lines).toContain("  Errore del turno: errore inventato");
    expect(lines.every((line) => line.length <= 200)).toBe(true);
  });

  it("groups a chat's signals by type, with the tools they name", () => {
    expect(
      koalaReviewChatSummary([
        { code: "turn_failed", detail: "a" },
        { code: "tool_error", tool: "web_fetch", detail: "403" },
        { code: "tool_error", tool: "web_fetch", detail: "404" },
        { code: "tool_refused", tool: "send_email", refusal: "approval_denied", detail: "no" },
        { code: "tool_repeated", tool: "web_search", count: 5 },
        { code: "turn_failed", detail: "b" },
      ]),
    ).toBe(
      "Segnali: turno fallito 2 · strumento con errore 2 (web_fetch) · rifiuto 1 (send_email: approval_denied) · strumento ripetuto 1 (web_search ×5)",
    );
  });

  it("keeps a chat's text on one printable line", () => {
    expect(koalaReviewClip("a\u0007b\u001b[31mc d")).toBe("a b [31mc d");
    expect(koalaReviewSignalLine({ code: "unanswered", detail: "Mi rispondi?" })).toBe(
      "richiesta della persona senza risposta: «Mi rispondi?»",
    );
  });
});
