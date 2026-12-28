import type { HostScreen, HostScreenAction } from "@secondfire/adapters/host-screen";
import { describe, expect, it, vi } from "vitest";
import type { LiveWindowTarget } from "../this-computer/host-screen.js";
import { createDesktopWindowWatch, proposalActions } from "./window-watch-host.js";

const click = { kind: "click", x: 0.5, y: 0.5 } as const;
const never = () => new AbortController().signal;

/** A fake Mac with one shared test window and no real capture. */
function fakeMac(options: { allowWatch?: boolean; allowProposal?: boolean } = {}) {
  let share: { grant: string; app: string } | undefined = { grant: "g1", app: "Test window" };
  let shareSignal = new AbortController();
  const acted: HostScreenAction[][] = [];
  const screen: HostScreen = {
    observe: async () => ({
      app: "test.window",
      tree: "",
      canWatch: true,
      snapshot: "snap-1",
      image: { mimeType: "image/jpeg", data: "", width: 101, height: 51 },
    }),
    async *watch(scope) {
      for (const frame of ["/9j/a", "/9j/b"]) {
        if (scope.signal.aborted) return;
        yield frame;
      }
      // The window stays the same until the share ends or the watch stops.
      await new Promise((resolve) => scope.signal.addEventListener("abort", resolve));
    },
    act: async (_scope, _app, actions) => {
      acted.push([...actions]);
      return { completed: actions.length };
    },
    close: async () => undefined,
  };
  const confirmWatch = vi.fn(async () => options.allowWatch ?? true);
  const confirmProposal = vi.fn(
    async (_app: string, _proposal: unknown, _signal: AbortSignal) => options.allowProposal ?? true,
  );
  const host = createDesktopWindowWatch({
    share: () => share,
    target: (grant): LiveWindowTarget | undefined =>
      share?.grant === grant
        ? { appId: "test.window", pid: 7, signal: shareSignal.signal }
        : undefined,
    screen: () => screen,
    confirmWatch,
    confirmProposal,
    locked: () => false,
    lockSignal: never,
  });
  return {
    host,
    acted,
    confirmWatch,
    confirmProposal,
    endShare() {
      share = undefined;
      shareSignal.abort();
    },
    shareAgain() {
      share = { grant: "g2", app: "Test window" };
      shareSignal = new AbortController();
    },
  };
}

/** A fake phone: reads frames until it has `count`, then leaves. */
async function phone(frames: AsyncIterable<string>, count: number) {
  const seen: string[] = [];
  for await (const frame of frames) {
    seen.push(frame);
    if (seen.length === count) break;
  }
  return seen;
}

describe("desktop window watch", () => {
  it("streams the shared window only after a yes on the Mac", async () => {
    const mac = fakeMac();
    expect(await phone(mac.host.watch("space-a", never()), 2)).toEqual(["/9j/a", "/9j/b"]);
    expect(mac.confirmWatch).toHaveBeenCalledWith("Test window", expect.any(AbortSignal));

    // The same phone reconnecting in the same Space is not asked again.
    await phone(mac.host.watch("space-a", never()), 1);
    expect(mac.confirmWatch).toHaveBeenCalledOnce();
  });

  it("refuses without a share or when the Mac declines", async () => {
    const declined = fakeMac({ allowWatch: false });
    await expect(phone(declined.host.watch("space-a", never()), 1)).rejects.toThrow(
      "Watching was declined on your computer.",
    );
    const unshared = fakeMac();
    unshared.endShare();
    await expect(phone(unshared.host.watch("space-a", never()), 1)).rejects.toThrow(
      "Share a window with Point and Ask on your computer first.",
    );
    expect(unshared.confirmWatch).not.toHaveBeenCalled();
  });

  it("keeps frames, proposals and Stop inside the Space the watch started in", async () => {
    const mac = fakeMac();
    await phone(mac.host.watch("space-a", never()), 1);
    await expect(phone(mac.host.watch("space-b", never()), 1)).rejects.toThrow("another Space");
    await expect(mac.host.propose("space-b", click, never())).rejects.toThrow("another Space");
    mac.host.stop("space-b");
    expect(await mac.host.propose("space-a", click, never())).toBe("applied");
    expect(mac.confirmProposal).toHaveBeenCalledOnce();
    expect(mac.acted).toEqual([[{ kind: "click", x: 50, y: 25 }]]);
  });

  it("acts only after the proposal is confirmed on the Mac", async () => {
    const mac = fakeMac({ allowProposal: false });
    await phone(mac.host.watch("space-a", never()), 1);
    expect(await mac.host.propose("space-a", click, never())).toBe("declined");
    expect(mac.acted).toEqual([]);
    expect(
      proposalActions(
        { kind: "scroll", direction: "up", x: 0, y: 1 },
        { snapshot: "s", width: 101, height: 51 },
      ),
    ).toEqual([{ kind: "scroll", direction: "up", amount: 3, x: 0, y: 50 }]);
  });

  it("dismisses the Mac question when the phone cancels its proposal", async () => {
    const mac = fakeMac();
    await phone(mac.host.watch("space-a", never()), 1);
    let question: AbortSignal | undefined;
    mac.confirmProposal.mockImplementationOnce(async (_app, _proposal, signal: AbortSignal) => {
      question = signal;
      await new Promise((resolve) => signal.addEventListener("abort", resolve));
      return false;
    });
    const request = new AbortController();
    const outcome = mac.host.propose("space-a", click, request.signal);
    await vi.waitFor(() => expect(question).toBeDefined());
    request.abort();
    expect(await outcome).toBe("cancelled");
    expect(question?.aborted).toBe(true);
    expect(mac.acted).toEqual([]);
  });

  it("ends on Stop from the phone or the Mac, and a new share asks again", async () => {
    const mac = fakeMac();
    await phone(mac.host.watch("space-a", never()), 1);
    mac.host.stop("space-a");
    expect(await mac.host.propose("space-a", click, never())).toBe("stopped");

    await phone(mac.host.watch("space-a", never()), 1);
    const seen: string[] = [];
    const open = (async () => {
      for await (const frame of mac.host.watch("space-a", never())) seen.push(frame);
    })();
    await vi.waitFor(() => expect(seen).toEqual(["/9j/a", "/9j/b"]));
    mac.endShare();
    await open;
    expect(await mac.host.propose("space-a", click, never())).toBe("stopped");

    mac.shareAgain();
    await phone(mac.host.watch("space-b", never()), 1);
    expect(mac.confirmWatch).toHaveBeenCalledTimes(3);
    expect(mac.acted).toEqual([]);
  });
});
