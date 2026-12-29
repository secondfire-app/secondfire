import { describe, expect, it } from "vitest";
import { CallStarts } from "./secondfire-call-starts.js";

/** Takes places in order, on a clock the test moves. */
function call() {
  let next = 0;
  let now = 0;
  const starts = new CallStarts(
    () => next++,
    () => now,
  );
  const line = (speaker: "agent" | "party") => (text: string, itemId?: string) =>
    ({ type: "transcript", speaker, text, itemId }) as const;
  const [caller, voice] = [line("party"), line("agent")];
  return {
    starts,
    caller: (text: string, id?: string) => starts.ends(caller(text, id)),
    voice: (text: string, id?: string) => starts.ends(voice(text, id)),
    repeats: (text: string, id?: string) => starts.repeats(caller(text, id)),
    wait: (ms: number) => {
      now += ms;
    },
  };
}

describe("where the lines of a call begin", () => {
  it("is where their speech started, for each speaker on its own", () => {
    const { starts, caller, voice } = call();
    starts.callerStarts();
    starts.voiceSounds();
    // The first start gave no word before the next one, so the words are the second's.
    starts.callerStarts();
    expect(voice("Which one?")).toBe(1);
    expect(caller("Never mind.")).toBe(2);
  });

  it("is a new place after words that never got a transcript", () => {
    const { starts, caller } = call();
    starts.callerStarts();
    starts.callerSays();
    starts.callerStarts();
    expect(caller("Later?")).toBe(1);
    starts.callerSays("And");
    starts.callerStarts();
    // Two lines can begin with the same word.
    starts.callerSays("And");
    expect(caller("And the pens?")).toBe(3);
    starts.callerSays("And");
    starts.callerStarts();
    expect(caller("And the books?")).toBe(5);
    // Without a start, the words themselves tell.
    starts.callerSays("Count the");
    starts.callerSays("Where");
    expect(caller("Where are they?")).toBe(7);
  });

  it("stays the same for a line that goes on after a pause", () => {
    const { starts, caller } = call();
    starts.callerSays("Count the bo");
    starts.callerStarts();
    starts.callerSays("Count the books and");
    starts.callerStarts();
    starts.callerSays("Count the books and");
    expect(caller("Count the books and pens.")).toBe(0);
  });

  it("stays the same when the final transcript corrects the first words", () => {
    const { starts, caller } = call();
    starts.callerSays("New leaf");
    expect(caller("Any new leads?")).toBe(0);
  });

  it("does not come from a noise long before", () => {
    const { starts, caller, wait } = call();
    starts.callerStarts();
    wait(15_000);
    starts.callerSays();
    expect(caller("Thanks.")).toBe(1);
    starts.callerStarts();
    wait(15_000);
    expect(caller("Bye.")).toBe(3);
  });

  it("follows the service's own names, in whatever order transcripts come", () => {
    const { starts, caller, repeats } = call();
    for (const id of ["a", "b", "c"]) starts.callerStarts(id);
    expect(caller("Third", "c")).toBe(2);
    expect(repeats("Third", "c")).toBe(true);
    expect(repeats("Third", "a")).toBe(false);
    expect(caller("First", "a")).toBe(0);
    // One with no start is new, whatever is still open.
    expect(caller("Fourth", "d")).toBe(3);
  });

  it("is new for what the voice says after the caller cut it off", () => {
    const { starts, voice } = call();
    starts.voiceSounds("1");
    starts.callerStarts();
    starts.voiceSounds("2");
    expect(voice("Sure.", "2")).toBe(2);
    expect(voice("There are", "1")).toBe(0);
    starts.voiceSounds();
    starts.callerStarts();
    starts.voiceSounds();
    expect(voice("As I said.")).toBe(5);
  });

  it("is forgotten when the session breaks off", () => {
    const { starts, caller } = call();
    starts.callerSays("Count");
    starts.reset();
    expect(caller("Count them.")).toBe(1);
  });
});
