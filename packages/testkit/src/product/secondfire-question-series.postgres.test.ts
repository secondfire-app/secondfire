import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ModelEmulatorStep } from "../model-emulator.js";
import { said, startInterruptedTurns } from "./secondfire-interrupted-turns.test-support.js";

const subjects = [
  "pareti",
  "sedie",
  "tavolo",
  "luce",
  "pavimento",
  "nome",
  "tende",
  "quadri",
  "pianta",
  "scaffale",
  "lavagna",
  "tappeto",
  "schermo",
  "orologio",
  "simbolo",
];
const opinions = [
  "Glicine",
  "Otto sedute",
  "Ovale",
  "Calda",
  "Rovere",
  "Orione",
  "A rullo",
  "In fila",
  "Felce",
  "Basso",
  "Magnetica",
  "Verde",
  "A nord",
  "Analogico",
  "Cometa",
];
const question = (subject: string) => `Qual è il tuo parere su «${subject}»?`;
const prompt = `Chiedimi un parere alla volta su tutti i 15 punti, poi riepilogali in ordine. ${subjects.join(", ")}`;
const ask = (subject: string, more: boolean, itemId?: string): ModelEmulatorStep => ({
  expect() {},
  response: {
    type: "tool",
    name: "ask_user",
    id: subject,
    arguments: {
      question: question(subject),
      options: ["Da decidere", "Nessuna preferenza"],
      ...(more ? { more_questions: true } : {}),
      ...(itemId ? { series_item_id: itemId } : {}),
    },
  },
});
const reply = (text: string): ModelEmulatorStep => ({
  expect() {},
  response: { type: "text", text },
});
type Chat = {
  messages: {
    id: string;
    role: string;
    blocks: { kind: string; status?: string; text?: string; answer?: string }[];
  }[];
};

describe.skipIf(!process.env.DATABASE_URL || process.env.VERIFY_DATABASE !== "1")(
  "one question at a time",
  () => {
    let turns: Awaited<ReturnType<typeof startInterruptedTurns>>;
    beforeAll(async () => {
      turns = await startInterruptedTurns();
    });
    afterAll(() => turns?.stop());

    async function parkSeries(bot: { id: string; spaceId: string; userId: string }) {
      const thread = await turns.db.thread.findUniqueOrThrow({ where: { botId: bot.id } });
      const notes = `work-continuity: phase=waiting_user thread="${thread.id}" spent=2\nPareri sulla sala`;
      return turns.db.scratchpadItem.create({
        data: {
          botId: bot.id,
          userId: bot.userId,
          spaceId: bot.spaceId,
          status: "parked",
          notes,
          title: "Pareri sulla sala",
        },
      });
    }

    it.each([
      ["Fermiamoci qui per oggi.", "parked", "In pausa"],
      ["Annulla la serie.", "done", "Annullata"],
      ["Lascia stare la sala, cambiamo discorso.", "done", "Cambiato argomento"],
    ])(
      "does not recheck after the model records a change of plan: %s",
      async (answer, status, title) => {
        const steps: ModelEmulatorStep[] = [];
        await turns.withBot("never", steps, async (bot) => {
          const item = await parkSeries(bot);
          steps.push(
            ask("pareti", true, item.id),
            {
              expect() {},
              response: {
                type: "tool",
                id: "change",
                name: "scratchpad_update",
                arguments: { itemId: item.id, status, title },
              },
            },
            reply("Va bene."),
          );
          const id = await bot.send(prompt);
          await bot.answer(id, (await bot.card(id)).id, answer);
          await bot.status(id, "completed");
          expect(
            await turns.db.scratchpadItem.findUnique({ where: { id: item.id } }),
          ).toMatchObject({ status, title });
          const chat = await bot.rpc<Chat>("threads/get", { botId: bot.id });
          expect(
            chat.messages.flatMap((m) => m.blocks).filter((b) => b.kind === "ask"),
          ).toMatchObject([{ status: "answered" }]);
        });
      },
    );

    it("allows only one pending question when the model emits two calls together", async () => {
      await turns.withBot(
        "never",
        [
          {
            expect() {},
            response: {
              type: "tools",
              calls: ["pareti", "sedie"].map((subject) => ({
                id: subject,
                name: "ask_user",
                arguments: {
                  question: question(subject),
                  options: ["A", "B"],
                  more_questions: true,
                },
              })),
            },
          },
        ],
        async (bot) => {
          const id = await bot.send(prompt);
          await bot.status(id, "waiting_input");
          const chat = await bot.rpc<Chat>("threads/get", { botId: bot.id });
          expect(
            chat.messages
              .flatMap((m) => m.blocks)
              .filter((b) => b.kind === "ask" && b.status === "pending"),
          ).toHaveLength(1);
          await bot.rpc("threads/stop", { botId: bot.id });
        },
      );
    });
    it.each([true, false])(
      "recovers three acknowledgements and delivers all fifteen opinions once (parked %s)",
      async (parked) => {
        const steps: ModelEmulatorStep[] = [];
        await turns.withBot("never", steps, async (bot) => {
          const item = parked ? await parkSeries(bot) : undefined;
          for (const [i, subject] of subjects.entries()) {
            if ([5, 8, 12].includes(i)) steps.push(reply("Parere registrato."));
            steps.push(ask(subject, i < subjects.length - 1, item?.id));
          }
          if (item) {
            steps.push({
              expect() {},
              response: {
                type: "tool",
                id: "finish",
                name: "scratchpad_update",
                arguments: {
                  itemId: item.id,
                  status: "done",
                  notes: item.notes.replace("phase=waiting_user", "phase=done"),
                },
              },
            });
          }
          const report = opinions.map((value, i) => `${i + 1}. ${value}`).join("\n");
          steps.push({
            expect(request) {
              const context = said(request).join("\n");
              expect(context).toContain(prompt);
              for (const value of opinions) expect(context).toContain(value);
            },
            response: { type: "text", text: report },
          });
          const id = await bot.send(prompt);
          const blocks = async () =>
            (await bot.rpc<Chat>("threads/get", { botId: bot.id })).messages
              .filter((m) => m.role === "bot")
              .flatMap((m) => m.blocks.map((block) => ({ ...block, id: m.id })));
          let first = "";
          for (const [i, subject] of subjects.entries()) {
            await bot.status(id, "waiting_input");
            const pending = (await blocks()).filter(
              (b) => b.kind === "ask" && b.status === "pending",
            );
            expect(pending).toMatchObject([{ text: question(subject) }]);
            if (i === 0) first = pending[0]!.id;
            if (i === 1) await expect(bot.answer(id, first, opinions[0]!)).rejects.toThrow(/409/);
            await bot.answer(id, pending[0]!.id, opinions[i]!);
          }
          await bot.status(id, "completed");
          if (item)
            expect(
              await turns.db.scratchpadItem.findUnique({ where: { id: item.id } }),
            ).toMatchObject({
              status: "done",
              notes: item.notes.replace("phase=waiting_user", "phase=done"),
            });
          const result = await blocks();
          expect(result.filter((b) => b.kind === "ask").map((b) => b.answer)).toEqual(opinions);
          expect(result.filter((b) => b.kind === "text").at(-1)?.text).toBe(report);
          await expect(bot.answer(id, first, "In ritardo")).rejects.toThrow(/409/);
        });
      },
      60000,
    );

    it.each([true, false])(
      "continues a single active task after an answer (linked %s)",
      async (linked) => {
        const steps: ModelEmulatorStep[] = [];
        await turns.withBot("never", steps, async (bot) => {
          const item = await parkSeries(bot);
          const notes = item.notes.replace("phase=waiting_user", "phase=in_progress");
          await turns.db.scratchpadItem.update({
            where: { id: item.id },
            data: { status: "open", notes },
          });
          steps.push(
            ask("pareti", true, linked ? item.id : undefined),
            reply("Registrato."),
            {
              expect(request) {
                expect(said(request).join("\n")).toContain("The work is still open");
              },
              response: {
                type: "tool",
                id: "park",
                name: "scratchpad_update",
                arguments: {
                  itemId: item.id,
                  status: "parked",
                  notes: item.notes.replace("spent=2", "spent=3"),
                },
              },
            },
            ask("sedie", true, item.id),
          );
          const id = await bot.send(prompt);
          await bot.answer(id, (await bot.card(id)).id, "Glicine");
          await bot.status(id, "waiting_input");
          const chat = await bot.rpc<Chat>("threads/get", { botId: bot.id });
          expect(
            chat.messages.flatMap((m) => m.blocks).filter((b) => b.kind === "ask"),
          ).toMatchObject([
            { status: "answered", text: question("pareti") },
            { status: "pending", text: question("sedie") },
          ]);
          await bot.rpc("threads/stop", { botId: bot.id });
        });
      },
    );

    it("leaves an ordinary question alone", async () => {
      await turns.withBot("never", [ask("pareti", false), reply("Ho preso nota.")], async (bot) => {
        const id = await bot.send("Chiedimi solo il colore delle pareti.");
        await bot.answer(id, (await bot.card(id)).id, "Glicine");
        await bot.status(id, "completed");
      });
    });

    it("allows a person to pause and stops after one check even if the model only replies in text", async () => {
      await turns.withBot(
        "never",
        [ask("pareti", true), reply("Va bene."), reply("Ci fermiamo qui.")],
        async (bot) => {
          const id = await bot.send(prompt);
          await bot.answer(id, (await bot.card(id)).id, "Fermiamoci qui per oggi.");
          await bot.status(id, "completed");
          const chat = await bot.rpc<Chat>("threads/get", { botId: bot.id });
          expect(
            chat.messages.flatMap((m) => m.blocks).filter((b) => b.kind === "ask"),
          ).toMatchObject([{ status: "answered" }]);
        },
      );
    });
    it("does not revive a cancelled series", async () => {
      await turns.withBot("never", [ask("pareti", true)], async (bot) => {
        const id = await bot.send(prompt);
        const card = await bot.card(id);
        await bot.rpc("threads/stop", { botId: bot.id });
        await bot.status(id, "cancelled");
        const chat = await bot.rpc<Chat>("threads/get", { botId: bot.id });
        expect(
          chat.messages
            .flatMap((m) => m.blocks)
            .filter((b) => b.kind === "ask" && b.status === "pending"),
        ).toHaveLength(0);
        await expect(bot.answer(id, card.id, "In ritardo")).rejects.toThrow(/409/);
      });
    });
  },
);
