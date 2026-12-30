import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { postgresOnly } from "../phone-calls/phone-call.test-support.js";
import type { TestCall } from "./secondfire-call-order.test-support.js";
import { liveCallFixture } from "./secondfire-call-order.test-support.js";

const calls = liveCallFixture();
const { connect } = calls;

/** A question is with the bot, which has not answered yet. */
async function lookUp(call: TestCall) {
  call.voice.words("Nuovi lead?");
  call.voice.hear("Nuovi lead?");
  call.voice.handOver("check");
  await call.idle();
}

/** Lets what the voice reported reach the chat before anything else happens. */
async function then(call: TestCall, happens: () => void) {
  happens();
  await call.idle();
}

(postgresOnly ? describe : describe.skip)("order of a live call (PostgreSQL)", () => {
  afterEach(() => calls.endCalls());
  afterAll(() => calls.close());

  it("puts words over the answer that landed while they were said, and leaves it unread", async () => {
    const call = await connect();
    await lookUp(call);
    await then(call, () => call.voice.start());
    await call.answer("Due.");
    call.voice.hear("Ci sei?");
    await call.hangUp();
    expect(await call.chat()).toEqual(["user: Nuovi lead?", "user: Ci sei?", "bot: Due."]);
    expect(await call.unread()).toBe(true);
  });

  it("keeps the place of words with no transcript away from the next sentence", async () => {
    const call = await connect();
    await lookUp(call);
    await then(call, () => {
      call.voice.start();
      call.voice.emit({ type: "party_speaking" });
    });
    await call.answer("Due.");
    await then(call, () => call.voice.start());
    call.voice.hear("Dopo?");
    await call.hangUp();
    expect(await call.chat()).toEqual(["user: Nuovi lead?", "bot: Due.", "user: Dopo?"]);
  });

  it.each([
    ["starts over", "Dopo", "Dopo?", ["bot: Due.", "user: Dopo?"]],
    ["goes on", "Prima o dopo", "Prima o dopo?", ["user: Prima o dopo?", "bot: Due."]],
  ])("tells from its words whether a sentence %s after a pause", async (_, words, final, end) => {
    const call = await connect();
    await lookUp(call);
    await then(call, () => call.voice.words("Prima"));
    await call.answer("Due.");
    await then(call, () => call.voice.start());
    await then(call, () => call.voice.words(words));
    call.voice.hear(final);
    await call.hangUp();
    expect(await call.chat()).toEqual(["user: Nuovi lead?", ...end]);
  });

  it("matches each transcript to its own start where the service names them", async () => {
    const call = await connect({ delegates: false });
    await then(call, () => call.voice.start("a"));
    await call.type("Scritto");
    await then(call, () => call.voice.start("b"));
    await call.type("Altro");
    await then(call, () => call.voice.start("c"));
    call.voice.hear("Terza", "c");
    // The second one never comes, and the first comes last.
    call.voice.hear("Prima", "a");
    await call.hangUp();
    expect(await call.chat()).toEqual([
      "user: Prima",
      "user: Scritto",
      "user: Altro",
      "user: Terza",
    ]);
  });

  it("keeps two sentences around an answer in two rows, with one piece of work", async () => {
    const call = await connect();
    await lookUp(call);
    await then(call, () => call.voice.hear("Conta i libri."));
    await call.answer("Due.");
    await then(call, () => call.voice.hear("E le penne?"));
    await then(call, () => call.voice.handOver("both"));
    const chat = ["user: Nuovi lead?", "user: Conta i libri.", "bot: Due.", "user: E le penne?"];
    // Already in place as the work appears: words, work and places are one write.
    expect(await call.chat()).toEqual(chat);
    const [, work, ...more] = await call.runs();
    expect(more).toEqual([]);
    expect(work!.prompt).toBe("Conta i libri.");
    const second = (await call.rows())[3];
    // The rest joins that work before it starts.
    expect(await call.steered()).toEqual([
      expect.objectContaining({ messageId: second!.id, runId: work!.id }),
    ]);
    await call.hangUp();
  });

  it("hands both sentences to work already under way", async () => {
    const call = await connect();
    await lookUp(call);
    await then(call, () => call.voice.hear("Conta i libri."));
    await call.type("Scritto");
    await then(call, () => call.voice.hear("E le penne?"));
    await then(call, () => call.voice.handOver("both"));
    const [work, ...more] = await call.runs();
    expect(more).toEqual([]);
    const rows = await call.rows();
    expect((await call.steered()).map(({ messageId, runId }) => [messageId, runId])).toEqual(
      ["Conta i libri.", "E le penne?"].map((text) => [
        rows.find((row) => row.text === text)!.id,
        work!.id,
      ]),
    );
    expect(rows.map(({ text }) => text)).toEqual([
      "Nuovi lead?",
      "Conta i libri.",
      "Scritto",
      "E le penne?",
    ]);
    await call.hangUp();
  });

  it("takes a repeated transcript event once, and words said twice twice", async () => {
    const call = await connect();
    call.voice.hear("Conta i libri?", "a");
    call.voice.hear("Conta i libri?", "a");
    await then(call, () => call.voice.handOver("count"));
    expect(await call.chat()).toEqual(["user: Conta i libri?"]);
    call.voice.hear("Sì.", "b");
    call.voice.hear("Sì.", "c");
    await then(call, () => call.voice.handOver("yes"));
    expect(await call.chat()).toEqual(["user: Conta i libri?", "user: Sì.", "user: Sì."]);
    await call.hangUp();
  });

  it("leaves an answer nobody saw or heard unread when the caller goes on talking", async () => {
    const call = await connect();
    await lookUp(call);
    await call.answer("Due.");
    await then(call, () => call.voice.hear("Dopo?"));
    await call.hangUp();
    expect(await call.unread()).toBe(true);
  });

  it.each([
    ["marks a heard answer read where the service names its lines", false],
    ["leaves it unread where sound and words have no name in common", true],
  ])("%s", async (_, delegates) => {
    const call = await connect({ delegates });
    call.voice.hear("Nuovi lead?", "a");
    if (delegates) call.voice.handOver("check");
    else call.voice.ask("check", "Nuovi lead?");
    await call.idle();
    await call.answer("Ne hai due.");
    expect(await call.unread()).toBe(true);
    expect(call.voice.toolResults.some(({ respond }) => respond)).toBe(true);
    const item = delegates ? undefined : "answer";
    call.voice.sound(300, item);
    if (item) call.voice.soundDone(item);
    await then(call, () => call.voice.say("Ne hai due.", delegates, item));
    await new Promise((resolve) => setTimeout(resolve, 450));
    await then(call, () => call.voice.start("b"));
    expect(await call.unread()).toBe(delegates);
    call.voice.hear("Grazie mille.", "b");
    await call.hangUp();
    expect(await call.unread()).toBe(delegates);
  });

  it.each([
    ["Ci sono sette libri rossi e nove quaderni verdi.", 8_000],
    ["Due.", 8_000],
    ["Ci sono sette libri rossi e nove quaderni verdi.", 0],
  ])("does not take another line for an interrupted answer: %s (%i ms)", async (text, ms) => {
    const call = await connect({ delegates: false });
    call.voice.hear("Quanti sono?", "q");
    await then(call, () => call.voice.ask("count", "Quanti sono?"));
    await call.answer(text);
    if (ms) call.voice.sound(ms, "a");
    await then(call, () => call.voice.start("stop"));
    call.voice.hear("Ferma.", "stop");
    call.voice.sound(700, "b");
    // The service closes the interrupted line late.
    call.voice.soundDone("a");
    call.voice.say(text, false, "a");
    call.voice.soundDone("b");
    await then(call, () => call.voice.say("Va bene.", false, "b"));
    await new Promise((resolve) => setTimeout(resolve, 850));
    await call.hangUp();
    expect(await call.unread()).toBe(true);
  });

  it.each([true, false])(
    "leaves an answer unread when only another line was heard (delegates: %s)",
    async (delegates) => {
      const call = await connect({ delegates });
      call.voice.hear("Quanti libri?", "a");
      if (delegates) call.voice.handOver("count");
      else call.voice.ask("count", "Quanti libri?");
      await call.idle();
      await call.answer("Ci sono sette libri rossi.");
      call.voice.sound(250);
      await then(call, () => call.voice.say("Un attimo.", delegates));
      await new Promise((resolve) => setTimeout(resolve, 350));
      await call.hangUp();
      expect(await call.unread()).toBe(true);
    },
  );

  describe("reads an answer only on the device's word that it played it", () => {
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

    /** The bot answers, and the voice is about to read it out. */
    async function answered(text = "Due.", options: Parameters<typeof connect>[0] = {}) {
      const call = await connect({ delegates: false, ...options });
      call.voice.hear("Quanti sono?", "q");
      await then(call, () => call.voice.ask("count", "Quanti sono?"));
      await call.answer(text);
      expect(await call.unread()).toBe(true);
      return call;
    }
    /** All of one line, in chunks of 100 ms, faster than it is played. */
    function read(call: TestCall, text = "Due.", ms = 400, item = "answer") {
      for (let at = 0; at < ms; at += 100) call.voice.sound(100, item);
      call.voice.soundDone(item);
      call.voice.say(text, false, item);
    }

    it("is read when they hang up right after its end", async () => {
      const call = await answered();
      read(call);
      await vi.waitFor(() => expect(call.device.chunks).toBe(4));
      await wait(420);
      await call.hangUp();
      expect(await call.unread()).toBe(false);
    });

    it("is unread when no sound had arrived as they hung up", async () => {
      const call = await answered();
      call.device.delayMs = 5_000;
      read(call);
      await wait(600);
      await call.hangUp();
      expect(call.device.chunks).toBe(0);
      expect(await call.unread()).toBe(true);
    });

    it("is unread when the connection stands still as they hang up", async () => {
      const call = await answered();
      call.client.pause();
      read(call);
      await wait(600);
      call.device.hangUp();
      await wait(350);
      expect(call.device.chunks).toBe(0);
      expect(await call.unread()).toBe(true);
      call.client.resume();
      await call.idle();
    });

    it("is unread when only half of it arrived", async () => {
      const call = await answered();
      call.device.takes = 2;
      read(call);
      await wait(700);
      expect(call.device.chunks).toBe(2);
      await call.hangUp();
      expect(await call.unread()).toBe(true);
    });

    it("is unread when they hang up in the middle of it", async () => {
      const call = await answered();
      read(call, "Due.", 1_500);
      await wait(700);
      await call.hangUp();
      expect(await call.unread()).toBe(true);
    });

    it("is unread when the report gets lost, or comes after the end", async () => {
      const call = await answered();
      call.device.silent = true;
      read(call);
      await wait(600);
      const { received } = call.device;
      call.device.hangUp();
      call.device.say({ type: "played", from: 1, to: received });
      await vi.waitFor(() => expect(call.client.readyState).toBe(call.client.CLOSED));
      await call.idle();
      expect(await call.unread()).toBe(true);
    });

    it("is unread when the report is of another answer", async () => {
      const call = await answered("Sono due libri rossi.");
      read(call, "Sono due libri rossi.");
      await vi.waitFor(() => expect(call.device.chunks).toBe(4));
      const first = call.device.received;
      call.voice.start("cut");
      call.voice.hear("E le penne?", "cut");
      await then(call, () => call.voice.ask("pens", "E le penne?"));
      await call.answer("Sono nove penne blu.");
      read(call, "Sono nove penne blu.", 400, "second");
      await vi.waitFor(() => expect(call.device.chunks).toBe(8));
      expect(call.device.received).toBeGreaterThan(first);
      await wait(600);
      await call.hangUp();
      expect(await call.unread()).toBe(true);
    });

    it.each(["older", "oldest"] as const)("is unread with an %s app", async (app) => {
      const call = await answered("Due.", { app });
      read(call);
      await wait(700);
      expect(call.device.chunks).toBe(4);
      await call.hangUp();
      expect(await call.unread()).toBe(true);
      expect((await call.chat()).at(-1)).toBe("bot: Due.");
    });

    it("is read when the device comes back and plays the rest", async () => {
      const call = await answered();
      call.device.takes = 2;
      read(call);
      await vi.waitFor(() => expect(call.device.chunks).toBe(2));
      await call.drop();
      call.device.takes = Number.POSITIVE_INFINITY;
      const back = await call.comeBack();
      await vi.waitFor(() => expect(call.device.chunks).toBe(4));
      await wait(500);
      await back.hangUp();
      expect(await call.unread()).toBe(false);
    });

    it("is unread when the device comes back and hangs up before the rest", async () => {
      const call = await answered();
      call.device.takes = 2;
      read(call);
      await vi.waitFor(() => expect(call.device.chunks).toBe(2));
      await call.drop();
      await wait(300);
      await (await call.comeBack()).hangUp();
      expect(await call.unread()).toBe(true);
    });

    it("is unread when the rest was left out because they had talked meanwhile", async () => {
      const call = await answered();
      call.device.takes = 2;
      read(call);
      await vi.waitFor(() => expect(call.device.chunks).toBe(2));
      await call.drop();
      call.device.takes = Number.POSITIVE_INFINITY;
      const back = await call.comeBack(true);
      // The device plays this right after the first half, and cannot tell that something is missing.
      read(call, "Eccomi.", 200, "next");
      await vi.waitFor(() => expect(call.device.chunks).toBe(4));
      await wait(500);
      await back.hangUp();
      expect(await call.unread()).toBe(true);
    });

    it("is unread when another device reports the same sound", async () => {
      const call = await answered();
      const { voice, device } = call;
      const other = await call.otherDevice();
      // Both calls number their sound from one.
      call.voice.sound(400, "other");
      call.voice.sound(400, "other");
      device.delayMs = 5_000;
      for (let at = 0; at < 4; at += 1) voice.sound(100, "answer");
      voice.soundDone("answer");
      voice.say("Due.", false, "answer");
      await vi.waitFor(() => expect(other.chunks).toBe(2));
      await wait(1_000);
      other.say({ type: "played", from: 1, to: other.received });
      await call.hangUp();
      expect(await call.unread()).toBe(true);
    });
  });

  it("keeps two sentences around a message in two rows when the later one ends first", async () => {
    const call = await connect();
    await then(call, () => call.voice.words("Conta i libri"));
    await call.type("Scritto");
    await then(call, () => call.voice.words("Cerca le penne"));
    call.voice.hear("Cerca le penne.");
    call.voice.hear("Conta i libri.");
    await then(call, () => call.voice.handOver("both"));
    await call.hangUp();
    expect(await call.chat()).toEqual([
      "user: Conta i libri.",
      "user: Scritto",
      "user: Cerca le penne.",
    ]);
  });

  it("keeps two sentences that begin alike around a message in two rows", async () => {
    const call = await connect();
    await then(call, () => call.voice.words("Vorrei sapere se domani"));
    await call.type("Scritto");
    await then(call, () => call.voice.start());
    await then(call, () => call.voice.words("Vorrei sapere se venerdì"));
    call.voice.hear("Vorrei sapere se domani è aperto.");
    call.voice.hear("Vorrei sapere se venerdì è aperto.");
    await then(call, () => call.voice.handOver("both"));
    await call.hangUp();
    expect(await call.chat()).toEqual([
      "user: Vorrei sapere se domani è aperto.",
      "user: Scritto",
      "user: Vorrei sapere se venerdì è aperto.",
    ]);
  });

  it("writes sentences it cannot place for certain in rows of their own", async () => {
    const call = await connect();
    // The service reports no start for the first, so the message may have come after it.
    await call.type("Scritto");
    call.voice.hear("Conta i libri.");
    call.voice.hear("Cerca le penne.");
    await then(call, () => call.voice.handOver("both"));
    await call.hangUp();
    expect(await call.chat()).toEqual([
      "user: Scritto",
      "user: Conta i libri.",
      "user: Cerca le penne.",
    ]);
  });

  it("writes a line of the voice once however often its transcript comes", async () => {
    const call = await connect({ delegates: false });
    call.voice.sound(20, "a");
    call.voice.say("Buongiorno.", false, "a");
    await then(call, () => call.voice.say("Buongiorno.", false, "a"));
    call.voice.sound(20, "b");
    await then(call, () => call.voice.say("Buongiorno.", false, "b"));
    await call.hangUp();
    expect(await call.chat()).toEqual(["bot: Buongiorno.", "bot: Buongiorno."]);
  });

  it("keeps the words of a new session that names its lines like the last one", async () => {
    const call = await connect({ delegates: false });
    call.voice.start("a");
    await then(call, () => call.voice.hear("Sì.", "a"));
    await call.renew();
    await then(call, () => call.voice.start("a"));
    await call.type("Scritto");
    call.voice.hear("Sì.", "a");
    await call.hangUp();
    expect(await call.chat()).toEqual(["user: Sì. Sì.", "user: Scritto"]);
  });

  it("leaves an answer unread when the caller cuts it off", async () => {
    const call = await connect();
    await lookUp(call);
    await call.answer("Ne hai due.");
    call.voice.sound(60_000);
    await then(call, () => call.voice.start());
    call.voice.say("Ne hai due.", true);
    call.voice.hear("Aspetta un momento.");
    await call.hangUp();
    expect(await call.unread()).toBe(true);
  });

  it("puts what both said before the answer above it, after an interruption too", async () => {
    const call = await connect();
    await lookUp(call);
    await then(call, () => call.voice.start());
    call.voice.hear("E quello?");
    call.voice.sound();
    call.voice.say("Quale intendi?");
    await then(call, () => call.voice.start());
    call.voice.hear("Lascia stare.");
    await call.answer("Due.");
    await call.hangUp();
    expect(await call.chat()).toEqual([
      "user: Nuovi lead?",
      "user: E quello?",
      "bot: Quale intendi?",
      "user: Lascia stare.",
      "bot: Due.",
    ]);
  });

  it("gives no place to sound that is held back and thrown away", async () => {
    const call = await connect();
    await lookUp(call);
    call.voice.sound(20);
    await then(call, () => call.voice.start());
    call.voice.hear("Prima?");
    await then(call, () => call.voice.say("Quale intendi?"));
    await call.answer("Due.");
    await call.hangUp();
    expect(await call.chat()).toEqual([
      "user: Nuovi lead?",
      "user: Prima?",
      "bot: Quale intendi?",
      "bot: Due.",
    ]);
  });

  it("keeps the place of a line the service closes late", async () => {
    const call = await connect();
    await lookUp(call);
    await then(call, () => call.voice.emit({ type: "party_speaking" }));
    await call.answer("Due.");
    await vi.waitFor(
      () => expect(call.voice.toolResults.some(({ respond }) => respond)).toBe(true),
      { timeout: 5_000 },
    );
    call.voice.hear("Prima?");
    await call.hangUp();
    expect(await call.chat()).toEqual(["user: Nuovi lead?", "user: Prima?", "bot: Due."]);
  });

  it("puts words handed over late before what was typed after them", async () => {
    const call = await connect();
    await then(call, () => call.voice.start());
    call.voice.hear("Prima?");
    await call.type("Scritto");
    await then(call, () => call.voice.handOver("check"));
    expect(await call.chat()).toEqual(["user: Prima?", "user: Scritto"]);
    expect(await call.runs()).toHaveLength(1);
    await call.hangUp();
  });

  it("tells open chats the place, with more written meanwhile than they load at once", async () => {
    const call = await connect();
    await lookUp(call);
    await then(call, () => call.voice.start());
    await call.answer("Due.");
    for (let line = 0; line < 45; line += 1) await call.type(`Riga ${line}`);
    call.voice.hear("Ci sei?");
    await call.hangUp();
    const { id, seq } = (await call.rows()).find(({ text }) => text === "Ci sei?")!;
    const told = (await call.eventsAfter(0)).find(({ payload }) => payload?.messageId === id);
    expect(told?.payload).toMatchObject({ seq });
    expect(told?.payload?.placeBefore).toHaveLength(46);
  });

  it("keeps the places when the device drops and comes back", async () => {
    const call = await connect();
    await lookUp(call);
    await then(call, () => call.voice.start());
    call.voice.hear("Ci sei?");
    await call.drop();
    await call.answer("Due.");
    await (await call.comeBack()).hangUp();
    expect(await call.chat()).toEqual(["user: Nuovi lead?", "user: Ci sei?", "bot: Due."]);
  });

  it("keeps the places when the call is lost for good", async () => {
    const call = await connect({ app: "oldest" });
    await lookUp(call);
    await then(call, () => call.voice.start());
    call.voice.hear("Ci sei?");
    await call.answer("Due.");
    await call.drop();
    await vi.waitFor(
      async () =>
        expect(await call.chat()).toEqual([
          "user: Nuovi lead?",
          "user: Ci sei?",
          "bot: Due.",
          "bot: voice_call",
        ]),
      { timeout: 5_000 },
    );
  });

  it("keeps the order with a voice that calls tools", async () => {
    const call = await connect({ delegates: false });
    call.voice.start("a");
    call.voice.hear("Nuovi lead?", "a");
    await then(call, () => call.voice.ask("check", "Nuovi lead?"));
    await then(call, () => call.voice.start("b"));
    await call.answer("Due.");
    call.voice.hear("Ci sei?", "b");
    await call.hangUp();
    // The request can show twice with these voices; only order counts here.
    expect([...new Set(await call.chat())]).toEqual([
      "user: Nuovi lead?",
      "user: Ci sei?",
      "bot: Due.",
    ]);
  });
});
