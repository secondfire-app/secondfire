import { expect, it } from "vitest";
import type { PilotPlan } from "./secondfire-pilot-page.js";
import { pilotCard } from "./secondfire-pilot-page.js";

const SAFE = "https://example.test";
const OPEN = "http://example.test";

it.each([
  ["reopens a connection there", OPEN, { reason: "line", reopen: "c".repeat(64) }, true],
  ["presses there", OPEN, { reason: "unsure" }, true],
  ["leads there from a secure one", SAFE, { reason: "delicate", leads: OPEN }, true],
  ["stays on a secure one", SAFE, { reason: "line", reopen: "c".repeat(64) }, false],
] as const)("says that a site is not secure when the action %s", (_name, site, more, said) => {
  const step = {
    gesture: { kind: "click", x: 1, y: 1 },
    name: "Apri",
    seal: "a".repeat(64),
    site,
    ...more,
  };
  const plan = { computerId: "computer", boot: "start", expiresAt: 1, job: "job", step };
  const { detail } = pilotCard({ task: "Prova" }, plan as unknown as PilotPlan);
  expect(detail.includes("This site is not secure")).toBe(said);
});
