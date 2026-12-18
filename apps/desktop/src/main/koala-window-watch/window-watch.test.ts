import type { HostScreenAction } from "@rakazo/adapters/host-screen";
import { describe, expect, it, vi } from "vitest";
import type { LiveWindowTarget } from "../this-computer/host-screen.js";
import type { WindowWatchDeps } from "./window-watch.js";
import { createWindowWatch } from "./window-watch.js";

const scroll: HostScreenAction[] = [{ kind: "scroll", direction: "down", x: 10, y: 10 }];

function testWindow() {
  const share = new AbortController();
  const target: LiveWindowTarget = { appId: "test.window", pid: 4242, signal: share.signal };
  const answers: Array<(yes: boolean) => void> = [];
  const deps = {
    target: (grant: string) => (grant === "grant" ? target : undefined),
    frames: async function* (_target: LiveWindowTarget, signal: AbortSignal) {
      for (const frame of ["/9j/one", "/9j/two", "/9j/three"]) {
        if (signal.aborted) return;
        yield frame;
      }
    } as WindowWatchDeps["frames"],
    confirm: vi.fn(() => new Promise<boolean>((resolve) => answers.push(resolve))),
    act: vi.fn(async () => undefined),
    locked: () => false,
  };
  const watch = createWindowWatch(deps, { grant: "grant", app: "Test" });
  return { deps, watch, share, answers };
}

describe("window watch", () => {
  it("forwards frames of the shared window and stops on Stop", async () => {
    const { watch } = testWindow();
    const seen: string[] = [];
    await watch.watch((frame) => {
      seen.push(frame);
      if (seen.length === 2) watch.stop();
    });
    expect(seen).toEqual(["/9j/one", "/9j/two"]);
    expect(watch.stopped).toBe(true);
  });

  it("sends nothing without a live share and ends on a non-JPEG frame", async () => {
    const none = testWindow();
    none.share.abort();
    const seen: string[] = [];
    await none.watch.watch((frame) => seen.push(frame));
    expect(seen).toEqual([]);

    const bad = testWindow();
    bad.deps.frames = async function* () {
      yield "/9j/ok";
      yield "iVBORw0KGgo";
      yield "/9j/after";
    };
    await bad.watch.watch((frame) => seen.push(frame));
    expect(seen).toEqual(["/9j/ok"]);
    expect(bad.watch.stopped).toBe(true);
  });

  it("runs a proposal only after the person at the Mac confirms it", async () => {
    const { deps, watch, answers } = testWindow();
    const declined = watch.propose(scroll);
    await vi.waitFor(() => expect(answers).toHaveLength(1));
    answers[0]!(false);
    expect(await declined).toBe("declined");
    expect(deps.act).not.toHaveBeenCalled();

    const applied = watch.propose(scroll);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[1]!(true);
    expect(await applied).toBe("applied");
    expect(deps.act).toHaveBeenCalledOnce();
  });

  it("drops a confirmed proposal after a newer proposal, the share ending, or Stop", async () => {
    const { deps, watch, share, answers } = testWindow();
    const older = watch.propose(scroll);
    const newer = watch.propose(scroll);
    await vi.waitFor(() => expect(answers).toHaveLength(2));
    answers[0]!(true);
    expect(await older).toBe("superseded");
    share.abort();
    answers[1]!(true);
    expect(await newer).toBe("stopped");
    expect(deps.act).not.toHaveBeenCalled();

    const second = testWindow();
    const pending = second.watch.propose(scroll);
    await vi.waitFor(() => expect(second.answers).toHaveLength(1));
    second.watch.stop();
    second.answers[0]!(true);
    expect(await pending).toBe("stopped");
    expect(await second.watch.propose(scroll)).toBe("stopped");
    expect(second.deps.act).not.toHaveBeenCalled();
  });
});
