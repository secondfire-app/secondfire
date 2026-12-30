import { expect, it } from "vitest";
import {
  flameArt,
  flameValue,
  newPortraitInput,
  portraitArt,
  portraitGaze,
  portraitRoster,
  portraitValue,
} from "./index.js";

const bot = { id: "agent-1", name: "Preventivi", description: "Invia le fatture", color: "orange" };
const choice = (changes = {}) => portraitValue({ ...bot, ...changes });

const drawing = (changes = {}) => flameArt(choice(changes), bot.id, 32);

it("recognizes roles before names and names before incidental work, ignoring accents and case", () => {
  expect(drawing({ title: "CONTABILITÀ" }).shape).toBe(13);
  expect(drawing().shape).toBe(20);
  expect(drawing({ name: "Scout" }).shape).toBe(13);
  expect(drawing({ name: "HR", color: "#456::shape_2" }).shape).toBe(21);
  expect(drawing({ name: "Clienti esteri" })).toMatchObject({ shape: 9, color: "#0CCBD6" });
  expect(drawing({ name: "Clienti" }).shape).toBe(14);
  expect(drawing({ name: "Inventory", description: "Posta" }).shape).toBe(17);
  expect(drawing({ name: "Scout", description: "Handles customer reviews" }).shape).toBe(10);
  expect(drawing({ name: "Customer support" }).shape).toBe(23);
});

it("keeps a personal picture or a selected drawing and never writes an inferred choice back", () => {
  for (const color of [
    "data:image/png;base64,AAAA",
    `/api/v1/bot-avatars/office/assistant/${"a".repeat(32)}`,
    flameValue(19, "#123456"),
  ]) {
    expect(choice({ color })).toBe(color);
  }
  expect(portraitValue(Object.freeze(bot))).not.toBe(bot.color);
});

it("previews the same catalog while creating a bot and respects a manual change", () => {
  const look = { id: bot.id, color: "orange", identity: bot.id };
  const name = "Magazzino";
  const created = newPortraitInput(look, [], name);
  expect(created.color).toBe(choice({ name }));
  expect(portraitValue({ ...created, name })).toBe(created.color);
  const color = flameValue(5, "#234567");
  expect(newPortraitInput({ ...look, color }, [], name).color).toBe(color);
  const photo = "data:image/png;base64,cGhvdG8=";
  expect(newPortraitInput({ ...look, color: photo }, [], name).color).toBe(photo);
});

it("uses the same simple drawing for an unknown role even after a rename or palette change", () => {
  const unknown = { ...bot, name: "Alba", description: "Draws pictures" };
  const value = portraitValue(unknown);
  expect(portraitValue({ ...unknown, name: "Composer", color: "#abcdef" })).toBe(value);
  expect(flameArt(value, unknown.id, 32).shape).toBeLessThan(12);
  expect(
    new Set(Array.from({ length: 60 }, (_, i) => portraitValue({ ...unknown, id: String(i) })))
      .size,
  ).toBeGreaterThan(6);
});

it("separates a waiting face from work, a result and a paused Space", () => {
  expect(portraitGaze("waiting")).toBe("watching");
  expect(portraitGaze("computer")).toBe("working");
  expect(portraitGaze("idle", "completed")).toBe("finished");
  expect(portraitGaze("working", "running", true)).toBe("paused");
});

it("shares the selected Space's current drawings and keeps photos and pauses in other Spaces", () => {
  const photo = "data:image/png;base64,AAAA";
  const before = { ...bot, status: "idle", color: photo };
  const current = { ...bot, status: "completed" };
  const roster = portraitRoster({
    spaces: [
      { id: "here", bots: [before] },
      { id: "elsewhere", paused: true, bots: [{ ...before, id: "photo" }] },
    ],
    current: { id: "here", bots: [current] },
  });
  expect(roster.get("photo")).toMatchObject({ value: photo, paused: true });
  expect(roster.get(bot.id)).toMatchObject({ value: choice(), status: "completed" });
  const art = portraitArt(roster.get(bot.id)!.value, bot.id);
  expect(art).toMatchObject({ shape: 20, phase: portraitArt(photo, bot.id).phase });
  expect(art.phase).not.toBe(portraitArt(choice(), "another").phase);
});
