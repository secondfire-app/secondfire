import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { desktop } from "../desktop-state.js";
import { registerDesktopTrayQuickAsk } from "../system/tray-quick-ask.js";
import {
  appPage,
  mac,
  NOTHING,
  power,
  readable,
  reportOf,
  resetMac,
} from "./activity.test-support.js";

vi.mock("electron", async () => (await import("./activity.test-support.js")).electron);
vi.mock("../ipc/ipc.js", async () => (await import("./activity.test-support.js")).ipc);
vi.mock("./activity-notch.js", async () => (await import("./activity.test-support.js")).notch);
vi.mock("./activity-panel.js", async () => (await import("./activity.test-support.js")).panel);
vi.mock(
  "../mini-chat/install.js",
  async () => (await import("./activity.test-support.js")).miniChat,
);

/** How a Mac comes back: what it tells, in which order, and what it answers when asked. */
type Look = "new" | "current";
const ANSWERS = ["active", "locked", "unknown"];
let page: ReturnType<typeof appPage>;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setImmediate", "performance"] });
});
afterEach(() => {
  desktop.mainWindow = null;
  vi.useRealTimers();
});

async function start(look: Look) {
  resetMac();
  vi.clearAllTimers();
  page = appPage();
  const tray = registerDesktopTrayQuickAsk(vi.fn(), {
    platform: "darwin",
    systemRelease: "25.0.0",
  });
  tray.startTray();
  mac.refreshMenu = tray.refreshMenu;
  await Promise.resolve();
  if (look === "new") page.report(reportOf(page.begin(), "Anna"));
  else page.tellMenu("Anna", 4);
}

/** Whether the Mac shows the person's data, or in the new look has asked for it again. */
function isBack(look: Look) {
  if (look === "current") return readable().dock > 0;
  const asked = page.sender.send.mock.calls.some(([name]) => name === "desktop.activity.read");
  page.sender.send.mockClear();
  return asked || readable().dock > 0;
}

/** Every order in which these can come, each pair in its own. */
function orders(...pairs: string[][]): string[][] {
  if (!pairs.some((pair) => pair.length)) return [[]];
  return pairs.flatMap(([first, ...rest], index) =>
    first ? orders(...pairs.with(index, rest)).map((order) => [first, ...order]) : [],
  );
}
const sleep = ["suspend", "resume"];
const REAL = [
  ...orders(sleep),
  ...orders(["lock-screen", "unlock-screen"]),
  ...orders(sleep, ["lock-screen", "unlock-screen"]),
  // One of the two never comes, or was missed.
  ...orders(sleep, ["lock-screen"]),
  ...orders(sleep, ["unlock-screen"]),
];
const answersTo = (count: number): string[][] =>
  count ? answersTo(count - 1).flatMap((some) => ANSWERS.map((one) => [...some, one])) : [[]];

it.each<Look>(["new", "current"])(
  "opens only on a free screen, or an unlock where the system cannot tell, in the %s look",
  async (look) => {
    const failures: string[] = [];
    for (const order of REAL)
      for (const answers of answersTo(order.length)) {
        await start(look);
        const missing = new Set<string>();
        let unlocked = false;
        let shows = true;
        for (const [index, event] of order.entries()) {
          mac.idle = answers[index]!;
          power(event);
          if (event === "suspend" || event === "lock-screen") {
            missing.add(event);
            unlocked = false;
            shows = false;
          } else {
            missing.delete(event === "resume" ? "suspend" : "lock-screen");
            unlocked ||= event === "unlock-screen";
            shows =
              !missing.size && (mac.idle === "active" || (mac.idle === "unknown" && unlocked));
          }
          if (isBack(look) !== shows)
            failures.push(`${order.join(", ")} with ${answers.slice(0, index + 1).join(", ")}`);
          if (!shows) expect(readable()).toEqual(NOTHING);
        }
        // However it went, someone who uses the app on a screen that is not locked gets it back.
        vi.advanceTimersByTime(2000);
        page.press();
        if (mac.idle === "locked") expect(readable()).toEqual(NOTHING);
        mac.idle = "active";
        page.press();
        vi.advanceTimersByTime(1000);
        if (look === "new") page.report(reportOf(page.begin(), "Anna"));
        expect(readable().menu, order.join()).toContain("Anna");
      }
    expect(failures).toEqual([]);
  },
);

describe("where the system cannot tell", () => {
  beforeEach(async () => {
    await start("current");
    power("suspend");
    mac.idle = "unknown";
    power("resume");
  });

  it("stays shut until the unlock", () => {
    vi.advanceTimersByTime(3_600_000);
    expect(readable()).toEqual(NOTHING);
    power("unlock-screen");
    expect(readable().menu).toEqual(["Anna"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("opens for someone who uses the app, but not for a press from before or a passing pointer", () => {
    page.press("rawKeyDown");
    expect(readable()).toEqual(NOTHING);
    vi.advanceTimersByTime(2000);
    page.press("mouseMove");
    page.press("keyUp");
    expect(readable()).toEqual(NOTHING);
    page.press("rawKeyDown");
    expect(readable().menu).toEqual(["Anna"]);
  });
});

it("stays open where the system never tells and nothing took the screen away", async () => {
  await start("current");
  mac.idle = "unknown";
  page.tellMenu("Anna", 5);
  expect(readable()).toMatchObject({ dock: 5, menu: ["Anna"] });
});

it("opens at once when the system hears of the unlock just after the app does", async () => {
  await start("current");
  mac.idle = "locked";
  power("lock-screen", "unlock-screen");
  expect(readable()).toEqual(NOTHING);
  mac.idle = "active";
  vi.advanceTimersByTime(0);
  expect(readable().menu).toEqual(["Anna"]);
});
