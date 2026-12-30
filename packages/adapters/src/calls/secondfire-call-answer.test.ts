import type { RealtimeVoiceEvent, RealtimeVoiceSession } from "@secondfire/adapter-kit";
import { callLines, createCallReplySpeech, reduceLiveMessageBlocks } from "@secondfire/core";
import type { AppendEventInput } from "@secondfire/db";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveConversation } from "../providers/voice/openai/live-conversation.js";
import type { RunContext } from "../runs/assembly/run-context.js";
import { flushProgress } from "../runs/lifecycle/run-progress.js";
import { LiveVoiceFloor } from "./live-voice-floor.js";
import { callAnswer, deviceKind, endsQuestion } from "./secondfire-call-answer.js";
import { onlyAsks } from "./secondfire-spoken-words.js";

const loud = Buffer.from(
  Int16Array.from({ length: 2_400 }, (_, i) => 8_000 * Math.sin(i / 5)).buffer,
);

/** One call: what the caller hears, what the server asks for, and who has the floor. */
function call({
  marks = false,
  leaving = false,
  session = {} as { language?: string },
  locale = "it-IT",
} = {}) {
  const heard: string[] = [];
  const asked: string[] = [];
  const floor = new LiveVoiceFloor();
  const play = (event: RealtimeVoiceEvent) => {
    if (event.type === "audio") {
      heard.push(`(${event.payload})`);
      seq += 1;
      gate.sent(event.payload, seq);
    }
    if (event.type === "transcript" && event.speaker === "agent") heard.push(event.text);
  };
  const model = {
    say: (line: string) => void asked.push(line),
    answer: () => {},
    session: session as RealtimeVoiceSession,
  };
  let seq = 0;
  let playedTo = Number.POSITIVE_INFINITY;
  const heardByCaller = { playedWhole: ({ to }: { to: number }) => to <= playedTo };
  const gate = callAnswer(floor, "ios", () => ({
    ...{ model, delegations: { leaving }, heard: heardByCaller },
  }));
  gate.speaks(undefined, locale);
  const take = (event: RealtimeVoiceEvent) => gate.accept(event, marks).forEach(play);
  return {
    gate,
    floor,
    heard,
    asked,
    take,
    caller: (text: string) => take({ type: "transcript", speaker: "party", text }),
    voice: (text: string, sound = "suono", relayed?: boolean) => {
      take({ type: "audio", payload: sound });
      take({ type: "transcript", speaker: "agent", text, relayed });
    },
    answer: (id: string, text: string) => gate.delivered(id, text, true, "answer"),
    /** The device goes away and plays nothing more. */
    stopsPlaying: () => {
      playedTo = seq;
    },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("while the bot looks something up", () => {
  it("lets the server's line and a short question through, and never a guess", () => {
    const c = call();
    c.gate.begin("lead");
    c.voice("Non ho accesso ai lead.");
    c.voice("Ci sono tre lead.");
    vi.advanceTimersByTime(1_500);
    expect(c.asked).toEqual(["Un attimo, guardo."]);
    c.voice("Un attimo, guardo.", "cenno");
    c.voice("Un attimo, guardo. Non trovo niente.");
    c.caller("E quello là?");
    c.voice("Non c'è niente, giusto?");
    c.voice("Che cosa intendi?", "domanda");
    expect(c.heard).toEqual(["(cenno)", "Un attimo, guardo.", "(domanda)", "Che cosa intendi?"]);
  });

  it("asks for a line only when the answer is late, and once until the caller speaks again", () => {
    const quick = call();
    quick.gate.begin("lead");
    vi.advanceTimersByTime(1_400);
    quick.answer("lead", "Due lead.");
    vi.advanceTimersByTime(60_000);
    expect(quick.asked).toEqual([]);

    const slow = call();
    slow.gate.begin("lead");
    vi.advanceTimersByTime(20_000);
    expect(slow.asked).toEqual(["Un attimo, guardo."]);
    slow.caller("Ci sei?");
    vi.advanceTimersByTime(20_000);
    expect(slow.asked).toEqual(["Un attimo, guardo.", "Ci sono, sto guardando."]);
  });

  it("asks for its lines in the language of the voice, not of the caller's app", () => {
    const c = call({ session: { language: "it" }, locale: "en-US" });
    c.gate.begin("lead");
    vi.advanceTimersByTime(1_500);
    expect(c.asked).toEqual(["Un attimo, guardo."]);
  });

  it("says no line once the answer waits for its turn, and a goodbye to a caller who leaves", () => {
    const c = call();
    c.gate.begin("lead");
    c.gate.ready();
    vi.advanceTimersByTime(20_000);
    expect(c.asked).toEqual([]);

    const goodbye = call({ leaving: true });
    goodbye.gate.begin("lead");
    vi.advanceTimersByTime(1_500);
    goodbye.voice("A presto!", "ciao");
    expect(goodbye.heard).toEqual(["(ciao)", "A presto!"]);
  });
});

describe("whether the caller may know the answer already", () => {
  it("only after the model spoke aloud first, and never once a guess was muted", () => {
    const silent = call();
    silent.gate.begin("lead");
    expect(silent.gate.known("lead", "Due lead.")).toBe(false);

    const c = call();
    c.caller("Quanti lead oggi?");
    c.voice("Due lead.");
    c.gate.begin("lead");
    expect(c.gate.known("lead", "Due lead.")).toBe(true);
    c.voice("Anzi, tre lead.");
    expect(c.heard).not.toContain("Anzi, tre lead.");
    expect(c.gate.known("lead", "Due lead.")).toBe(false);
  });

  it("not when the device did not play it, or while more of it is held back", () => {
    const c = call();
    c.stopsPlaying();
    c.caller("Quanti lead oggi?");
    c.voice("Due lead.");
    c.gate.begin("lead");
    expect(c.gate.known("lead", "Due lead.")).toBe(false);

    const held = call();
    held.caller("Quanti lead oggi?");
    held.voice("Due lead.");
    held.gate.begin("lead");
    held.take({ type: "audio", payload: "suono" });
    expect(held.gate.known("lead", "Due lead.")).toBe(false);
  });

  it("tells the late transcript of a question from another question", () => {
    const c = call();
    c.take({ type: "party_speaking" });
    c.take({ type: "audio", payload: "suono" });
    c.take({ type: "party_speaking", late: true });
    c.caller("Quanti lead oggi?");
    c.gate.begin("lead");
    // Its own words end only now, and nothing of them was held back.
    c.take({ type: "transcript", speaker: "agent", text: "Due lead." });
    c.take({ type: "party_speaking" });
    c.caller("E gli ordini?");
    c.gate.begin("ordini");
    expect(c.gate.known("lead", "Due lead.")).toBe(true);
    expect(c.gate.known("ordini", "Tre ordini.")).toBe(false);
  });

  it("not for an earlier question either if words nobody heard can be about it", () => {
    const c = call();
    c.caller("Quanti lead oggi?");
    c.voice("Due lead.");
    c.gate.begin("lead");
    c.caller("E gli ordini?");
    c.gate.begin("ordini");
    c.voice("Nessun ordine.");
    expect(c.gate.known("lead", "Due lead.")).toBe(true);
    c.voice("I lead sono quattro.");
    expect(c.gate.known("lead", "Due lead.")).toBe(false);
  });
});

describe("what opens the voice again", () => {
  it("stays shut after a notice and opens with the answer", () => {
    const c = call();
    c.gate.begin("lead");
    const notice = { kind: "needs_user" } as const;
    c.gate.delivered("lead", "Mi serve un'approvazione.", true, notice.kind, endsQuestion(notice));
    c.voice("Mi serve un'approvazione.", "avviso");
    c.voice("Non ho accesso ai lead.");
    expect(c.heard).toEqual(["(avviso)", "Mi serve un'approvazione."]);
    c.caller("Fatto.");
    vi.advanceTimersByTime(1_500);
    expect(c.asked).toEqual(["Mi serve la tua approvazione nella chat."]);
    c.answer("lead", "Due lead.");
    c.voice("Due lead.", "risposta");
    c.voice("Altro?", "poi");
    expect(c.heard.slice(2)).toEqual(["(risposta)", "Due lead.", "(poi)", "Altro?"]);
  });

  it("reads one answer whole and keeps a guess about the other question out", () => {
    const c = call({ marks: true });
    c.gate.begin("lead");
    c.gate.begin("ordini");
    c.answer("lead", "Oggi due lead dal sito. Il primo è di Prato.");
    c.voice("Oggi due lead dal sito.", "uno", true);
    c.voice("Il primo è di Prato.", "due", true);
    c.voice("Agli ordini non ho accesso.", "negazione", true);
    expect(c.heard).toEqual(["(uno)", "Oggi due lead dal sito.", "(due)", "Il primo è di Prato."]);
  });

  it.each([
    [
      "Non ho accesso ai dati di ieri perché il calendario non è collegato.",
      "Non ho accesso ai dati.",
    ],
    ["Oggi ci sono due lead dal sito.", "Oggi ci sono due."],
  ])("does not take the words of “%s” for the next answer", (answer, guess) => {
    const c = call({ marks: true });
    c.gate.begin("lead");
    c.gate.begin("mail");
    c.answer("lead", answer);
    c.voice(answer, "risposta", true);
    c.voice(guess, "negazione");
    c.gate.begin("ordini");
    c.voice(guess, "negazione");
    expect(c.heard).toEqual(["(risposta)", answer]);
  });

  it("keeps what the voice says of its own before the answer, and not the reading", () => {
    const c = call();
    const lines = (text: string) =>
      c.gate
        .accept({ type: "transcript", speaker: "agent", text })
        .map((event) => event.type === "transcript" && (event.relayed ?? false));
    c.gate.begin("lead");
    c.answer("lead", "Hai due lead nuovi.");
    expect(lines("Un attimo.")).toEqual([false]);
    // The answer in other words is already in the chat.
    expect(lines("Sono due.")).toEqual([true]);
  });

  it("forgets an answer read in other words once there is a new question", () => {
    const c = call();
    c.gate.begin("lead");
    c.answer("lead", "Non vedo il calendario perché non è collegato.");
    c.voice("Al momento non vedo il calendario.", "risposta");
    c.gate.begin("ordini");
    c.voice("Non è collegato.", "negazione");
    expect(c.heard).toEqual(["(risposta)", "Al momento non vedo il calendario."]);
  });

  it("still reads an answer the caller talked over while another question waits", () => {
    const c = call();
    c.gate.begin("lead");
    c.gate.begin("ordini");
    c.answer("lead", "Oggi due lead dal sito.");
    c.take({ type: "speech_started" });
    c.voice("Non saprei.", "negazione");
    c.voice("Oggi due lead dal sito.", "risposta");
    expect(c.heard).toEqual(["(risposta)", "Oggi due lead dal sito."]);
  });

  it("does not play the end of a denial GPT Live had begun when the answer came", () => {
    const c = call({ marks: true });
    const live = new LiveConversation((event) => {
      if (event.type === "delegation") c.gate.begin(event.callId);
      c.take(event);
    });
    live.heard("Sono arrivati nuovi lead?", 0);
    live.delegated("lead");
    vi.advanceTimersByTime(300);
    live.said("Mi dispiace, non ho", 1_500);
    live.play(loud);
    vi.advanceTimersByTime(300);
    c.gate.ready();
    c.floor.speak({
      say: () => {
        c.answer("lead", "Due lead.");
        live.readResult(4_000);
      },
      unprompted: false,
      stillTrue: () => true,
    });
    live.said(" accesso ai lead.", 1_900);
    live.play(loud);
    vi.advanceTimersByTime(3_000);
    expect(c.heard).toEqual([]);
    live.said("Due lead.", 4_100);
    live.play(loud);
    vi.advanceTimersByTime(3_000);
    expect(c.heard.at(-1)).toBe("Due lead.");
    expect(c.heard).toHaveLength(2);
  });
});

it("has a line for each language of the app and finds questions in other scripts", () => {
  const languages = "ar de en es fr he hi id it ja ko nl pl pt-BR ru th tr uk vi zh-CN zh-TW".split(
    " ",
  );
  const waits = languages.map((language) => callLines(language).wait);
  expect(waits.filter((line) => line === callLines("en").wait)).toHaveLength(1);
  const traditional = ["zh-Hant", "zh_Hant_TW", "zh-HK"].map(
    (language) => callLines(language).still,
  );
  expect(traditional).toEqual(Array(3).fill("我在，還在看。"));
  expect(callLines("zh-Hans-HK").still).toBe("我在，还在看。");
  expect(callLines(undefined, "it").still).toBe("Ci sono, sto guardando.");
  expect(["¿Qué quieres decir?", "你是什么意思？", "ماذا تقصد؟"].every(onlyAsks)).toBe(true);
  expect(["Non trovo niente.", "Non c'è nulla. Va bene?", "?"].some(onlyAsks)).toBe(false);
});

it("records the kind of device and nothing else about it", () => {
  const agent = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/140";
  expect(deviceKind(`${agent} Secondfire/1.2 Electron/38`)).toBe("desktop");
  expect(deviceKind(agent)).toBe("web");
  expect(deviceKind("Secondfire/33 CFNetwork/3826 Darwin/25.1.0")).toBe("ios");
  expect(deviceKind("okhttp/4.12.0")).toBe("android");
  expect(deviceKind()).toBe("other");
});

it("an old turn-based reader never speaks a replaced draft", async () => {
  const reader = createCallReplySpeech();
  const heard: string[] = [];
  const append = async (event: AppendEventInput) => {
    const blocks = reduceLiveMessageBlocks([], { type: "progress", payload: event.payload });
    heard.push(reader.take([{ id: "progress:r", runId: "r", role: "bot", blocks }], "r"));
  };
  await flushProgress({
    run: { spaceId: "s", trigger: "user" },
    thread: { id: "t" },
    bot: { id: "b" },
    runId: "r",
    replyMode: "chat",
    source: { voiceCall: true },
    state: { reply: { pendingProgress: "Non ho accesso ai lead. Puoi" } },
    deps: { events: { append } },
  } as unknown as RunContext);
  heard.push(reader.finish("r", "Oggi sono arrivati due lead.", "m"));
  expect(heard.filter(Boolean)).toEqual(["Oggi sono arrivati due lead."]);
});
