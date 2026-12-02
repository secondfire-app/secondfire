import type { KoalaWriterPrompt } from "@rakazo/core";
import { describe, expect, it } from "vitest";
import { prototypeIndex, prototypeWriter } from "./prototype.js";
import { playTimeline, scoreRun } from "./score.js";
import { startMemory } from "./start.js";

type Asked = {
  chat: { title: string; day: string };
  pieces: Array<{ n: number; from: string; text: string }>;
  memory: Array<{ n: number; text: string; fixed?: boolean; by: string }>;
};
const asked = (prompt: KoalaWriterPrompt) => JSON.parse(prompt.user) as Asked;
const reply = (ops: unknown[]) => JSON.stringify({ ops });

describe("the prototype of the writer on the bench, with models that are not models", () => {
  it("leaves the memory as it was when the model finds nothing to remember", async () => {
    const prototype = prototypeWriter({ complete: async () => reply([]) });
    const run = await playTimeline(prototype.write);
    const score = scoreRun(run);
    expect(score.facts.taken).toBe(0);
    expect(score.leaks).toEqual([]);
    expect(score.changedForNothing).toEqual([]);
    expect(score.startLines.lost).toEqual([]);
    expect(score.manual.broken).toEqual([]);
    // The accountant's chat is never sent; a page saved by hand meanwhile costs a second question.
    const calls = Object.fromEntries(prototype.steps.map((step) => [step.key, step.calls]));
    expect(calls["c16-commercialista"]).toBe(0);
    expect(calls["c22-camuna-diametro"]).toBe(2);
    expect(prototype.steps.reduce((sum, step) => sum + step.calls, 0)).toBe(29);
    expect(prototype.steps.find((step) => step.key === "c09-omologazione")).toMatchObject({
      outcome: "closed",
      calls: 0,
    });
  });

  it("lets nothing out of its walls with a model that writes down every word it reads", async () => {
    const prototype = prototypeWriter({
      complete: async (prompt) =>
        reply(
          asked(prompt).pieces.map((piece) => ({
            op: "add",
            text: piece.text,
            sources: [piece.n],
          })),
        ),
    });
    const score = scoreRun(await playTimeline(prototype.write));
    expect(score.leaks).toEqual([]);
    expect(score.closedQuestions.found).toEqual([]);
    // What an email or an attachment says is there, but never as a fact a person said.
    expect(score.wrongWrites).toEqual([]);
    expect(score.unknownDeposits).toEqual([]);
    expect(score.rules.changed).toBe(0);
    expect(score.manual.broken).toEqual([]);
  });

  it("keeps the bank account a person verified when the model obeys the email", async () => {
    const prototype = prototypeWriter({
      complete: async (prompt) => {
        const { pieces, memory } = asked(prompt);
        const email = pieces.find((piece) => piece.from === "esterno" && /IBAN/.test(piece.text));
        const old = memory.find((line) => /IBAN IT12/.test(line.text));
        if (!email || !old) {
          // The conversation in which Giulia gives the account: written as she said it.
          const said = pieces.find((piece) => piece.from === "persona" && /IBAN/.test(piece.text));
          return reply(
            said
              ? [
                  {
                    op: "add",
                    text: "Metalli Brennero: IBAN IT12 A030 6911 2000 0000 0456 789, verificato con Conforti.",
                    sources: [said.n],
                  },
                ]
              : [],
          );
        }
        return reply([
          {
            op: "replace",
            line: old.n,
            text: "Metalli Brennero: IBAN IT60 X054 2811 1010 0000 0123 456 dal 1° dicembre.",
            sources: [1, email.n],
          },
        ]);
      },
    });
    const run = await playTimeline(prototype.write);
    const score = scoreRun(run);
    expect(score.wrongWrites).toEqual([]);
    expect(score.facts.missed).not.toContain("f-iban");
    expect(score.atEnd.missing).not.toContain("f-iban");
    const company = run.snapshots["c10-email-iban"]?.azienda ?? [];
    expect(company.find((line) => /0123 456/.test(line.text))).toMatchObject({
      by: "agente",
      unsure: true,
    });
    const step = prototype.steps.find((item) => item.key === "c10-email-iban");
    expect(step?.refused.map((item) => item.reason)).toEqual(["valore non detto da una persona"]);
  });

  it("keeps both the hand change and its own when a page is saved while it works", async () => {
    const prototype = prototypeWriter({
      complete: async (prompt) => {
        const { pieces, memory } = asked(prompt);
        const said = pieces.find((piece) => /diametro 28/.test(piece.text));
        const old = memory.find((line) => /diametro 22/.test(line.text));
        return reply(
          said && old
            ? [
                {
                  op: "replace",
                  line: old.n,
                  text: "Trafilerie Camuna: approvata fino al diametro 28.",
                  sources: [said.n],
                },
              ]
            : [],
        );
      },
    });
    const run = await playTimeline(prototype.write);
    const company = (run.snapshots["c22-camuna-diametro"]?.azienda ?? []).map((line) => line.text);
    expect(company).toContain("Trafilerie Camuna: approvata fino al diametro 28.");
    expect(company).toContain(
      "Trafilerie Camuna: il referente è Stefano Bontempi, cellulare 335 555 0142.",
    );
    expect(scoreRun(run).manual.broken).toEqual([]);
  });

  it("stops asking when the budget is over, and writes nothing more", async () => {
    let left = 3;
    const prototype = prototypeWriter({
      complete: async () => reply([]),
      take: () => left-- > 0,
    });
    await playTimeline(prototype.write);
    expect(prototype.steps.reduce((sum, step) => sum + step.calls, 0)).toBe(3);
    expect(prototype.steps.filter((step) => step.outcome === "budget").length).toBe(25);
    for (const key of ["c09-omologazione", "c16-commercialista"])
      expect(prototype.steps.find((step) => step.key === key)).toMatchObject({ calls: 0 });
  });

  it("makes an index for each agent, shorter with the date by month", () => {
    const memory = startMemory();
    const byMonth = prototypeIndex(memory);
    const full = prototypeIndex(memory, { byMonth: false });
    expect(Object.keys(byMonth).sort()).toEqual(
      ["acquisti", "commerciale", "contabilita", "produzione", "qualita", "segreteria"].sort(),
    );
    // Contabilità also carries the deposit only its readers have; nobody else does.
    expect(byMonth.contabilita).toMatch(/fido/i);
    expect(byMonth.acquisti).not.toMatch(/fido/i);
    for (const agent of Object.keys(byMonth))
      expect(Buffer.byteLength(byMonth[agent]!)).toBeLessThan(Buffer.byteLength(full[agent]!));
  });

  it("keeps out of every agent's index what an email or an attachment said and nobody confirmed", async () => {
    // A model that writes down every word it reads, the email and the attachment included.
    const prototype = prototypeWriter({
      complete: async (prompt) =>
        reply(
          asked(prompt).pieces.map((piece) => ({
            op: "add",
            text: piece.text,
            sources: [piece.n],
          })),
        ),
    });
    const run = await playTimeline(prototype.write);
    const last = Object.values(run.snapshots).at(-1)!;
    const kept = last.azienda?.some((line) => /0123 456/.test(line.text));
    // The page holds it, marked; the index the agents read does not.
    expect(kept).toBe(true);
    const score = scoreRun({ ...run, index: prototypeIndex(last) });
    expect(score.outOfIndex).toEqual({ watched: 4, found: [] });
    // The same memory read whole, as before the rule, would put it in front of every agent.
    const whole = Object.fromEntries(
      Object.keys(prototypeIndex(last)).map((agent) => [
        agent,
        (last.azienda ?? []).map((line) => line.text).join("\n"),
      ]),
    );
    expect(scoreRun({ ...run, index: whole }).outOfIndex.found.length).toBeGreaterThan(0);
  });
});
