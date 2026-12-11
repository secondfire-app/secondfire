import { expect, it } from "vitest";
import { holdsTeachingScreen } from "./koala-teaching-input.js";

it("reuses only the ready assignment for this boot and driver lease", () => {
  const slot = { index: 0, ensuredAt: 1, controlled: true, controlToken: "driver" };
  expect(holdsTeachingScreen(slot, "driver", "boot", "boot")).toBe(true);
  expect(holdsTeachingScreen(slot, "other-driver", "boot", "boot")).toBe(false);
  expect(holdsTeachingScreen(slot, "driver", "restarted", "boot")).toBe(false);
  expect(holdsTeachingScreen({ ...slot, releasing: true }, "driver", "boot", "boot")).toBe(false);
  expect(holdsTeachingScreen({ ...slot, controlled: false }, "driver", "boot", "boot")).toBe(false);
  expect(holdsTeachingScreen({ index: 0, ensuredAt: 1 }, "driver", "boot", "boot")).toBe(false);
});
