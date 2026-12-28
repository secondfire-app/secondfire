import type { WindowWatchProposal } from "@secondfire/contracts";
import { describe, expect, it, vi } from "vitest";
import type { LiveWindowTarget } from "../this-computer/host-screen.js";
import type { WindowWatchDeps } from "./window-watch.js";
import { createWindowWatch } from "./window-watch.js";

const scroll: WindowWatchProposal = { kind: "scroll", direction: "down", x: 0.5, y: 0.5 };
const never = () => new AbortController().signal;

/** A fake shared test window, a fake screen lock and a Mac that answers when told to. */
function testWindow() {
  const share = new AbortController();
  const lock = new AbortController();
  const target: LiveWindowTarget = { appId: "test.window", pid: 4242, signal: share.signal };
  const answers: Array<(yes: boolean) => void> = [];
  const questions: AbortSignal[] = [];
  const acts: Array<{ signal: AbortSignal; finish: () => void }> = [];
  const deps: WindowWatchDeps<WindowWatchProposal> = {
    target: (grant) => (grant === "grant" ? target : undefined),
    async *frames(_target, signal) {
      for (const frame of ["/9j/one", "/9j/two", "/9j/three"]) {
        if (signal.aborted) return;
        yield frame;
      }
    },
    confirm: vi.fn(
      (_app, _proposal, signal: AbortSignal) =>
        new Promise<boolean>((resolve) => {
          questions.push(signal);
          answers.push(resolve);
          signal.addEventListener("abort", () => resolve(false));
        }),
    ),
    act: vi.fn(
      (_target, _proposal, signal: AbortSignal) =>
        new Promise<void>((resolve) => acts.push({ signal, finish: resolve })),
    ),
    lockSignal: () => lock.signal,
  };
  const watch = createWindowWatch(deps, { grant: "grant", app: "Test", spaceId: "space-a" });
  return { deps, watch, share, lock, answers, questions, acts };
}

async function collect(frames: AsyncIterable<string>, onFrame?: (seen: string[]) => void) {
  const seen: string[] = [];
  for await (const frame of frames) {
    seen.push(frame);
    onFrame?.(seen);
  }
  return seen;
}

describe("window watch", () => {
  it("carries the Space it was opened in", () => {
    expect(testWindow().watch.spaceId).toBe("space-a");
  });

  it("forwards frames of the shared window and ends them on Stop", async () => {
    const { watch } = testWindow();
    const seen = await collect(watch.frames(never()), (frames) => {
      if (frames.length === 2) watch.stop();
    });
    expect(seen).toEqual(["/9j/one", "/9j/two"]);
    expect(watch.stopped).toBe(true);
  });

  it("keeps the watch when only the phone leaves, so it can reconnect", async () => {
    const { watch } = testWindow();
    const phone = new AbortController();
    expect(await collect(watch.frames(phone.signal), () => phone.abort())).toEqual(["/9j/one"]);
    expect(watch.stopped).toBe(false);
    expect(await collect(watch.frames(never()))).toHaveLength(3);
  });

  it("sends nothing without a live share and ends on a non-JPEG frame", async () => {
    const none = testWindow();
    none.share.abort();
    expect(await collect(none.watch.frames(never()))).toEqual([]);

    const bad = testWindow();
    bad.deps.frames = async function* () {
      yield "/9j/ok";
      yield "iVBORw0KGgo";
      yield "/9j/after";
    };
    expect(await collect(bad.watch.frames(never()))).toEqual(["/9j/ok"]);
    expect(bad.watch.stopped).toBe(true);
  });

  it("stops when reading the window fails", async () => {
    const { deps, watch } = testWindow();
    deps.frames = async function* () {
      yield "/9j/ok";
      throw new Error("capture failed");
    };
    await expect(collect(watch.frames(never()))).rejects.toThrow("capture failed");
    expect(await watch.propose(scroll)).toBe("stopped");
  });

  it("a locked screen ends frames at once and aborts input already running", async () => {
    const { deps, watch, lock, answers, acts } = testWindow();
    let frameSignal: AbortSignal | undefined;
    deps.frames = async function* (_target, signal) {
      frameSignal = signal;
      yield "/9j/one";
      await new Promise((resolve) => signal.addEventListener("abort", resolve));
    };
    const frames = collect(watch.frames(never()));
    const running = watch.propose(scroll);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers[0]!(true);
    await vi.waitFor(() => expect(acts).toHaveLength(1));
    lock.abort();
    expect(frameSignal?.aborted).toBe(true);
    expect(acts[0]!.signal.aborted).toBe(true);
    expect(await frames).toEqual(["/9j/one"]);
    acts[0]!.finish();
    expect(await running).toBe("applied");
    expect(await watch.propose(scroll)).toBe("stopped");
    expect(watch.stopped).toBe(true);
  });

  it("runs a proposal only after the person at the Mac confirms it", async () => {
    const { deps, watch, answers, acts } = testWindow();
    const declined = watch.propose(scroll);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers[0]!(false);
    expect(await declined).toBe("declined");
    expect(deps.act).not.toHaveBeenCalled();

    const applied = watch.propose(scroll);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]!(true);
    await vi.waitFor(() => expect(acts).toHaveLength(1));
    acts[0]!.finish();
    expect(await applied).toBe("applied");
    expect(deps.act).toHaveBeenCalledOnce();
  });

  it("never lets two proposals act at once", async () => {
    const { watch, answers, acts } = testWindow();
    const older = watch.propose(scroll);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers[0]!(true);
    await vi.waitFor(() => expect(acts).toHaveLength(1));

    const newer = watch.propose(scroll);
    expect(acts[0]!.signal.aborted).toBe(true);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]!(true);
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(acts).toHaveLength(1);

    acts[0]!.finish();
    await vi.waitFor(() => expect(acts).toHaveLength(2));
    expect(acts[1]!.signal.aborted).toBe(false);
    acts[1]!.finish();
    expect(await older).toBe("applied");
    expect(await newer).toBe("applied");
  });

  it("drops a pending proposal on a newer one, the share ending, or Stop", async () => {
    const { deps, watch, share, answers, questions } = testWindow();
    const older = watch.propose(scroll);
    const newer = watch.propose(scroll);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    expect(questions[0]!.aborted).toBe(true);
    expect(await older).toBe("superseded");
    share.abort();
    answers[1]!(true);
    expect(await newer).toBe("stopped");
    expect(deps.act).not.toHaveBeenCalled();

    const second = testWindow();
    const pending = second.watch.propose(scroll);
    await vi.waitFor(() => expect(second.questions).toHaveLength(1));
    second.watch.stop();
    expect(second.questions[0]!.aborted).toBe(true);
    expect(await pending).toBe("stopped");
    expect(await second.watch.propose(scroll)).toBe("stopped");
    expect(second.deps.act).not.toHaveBeenCalled();
  });
});
