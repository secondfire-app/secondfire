import { expect, it } from "vitest";
import { recordingEvents, teachingDesktopActions } from "./secondfire-teaching-input.js";

it("keeps coordinates, gesture order and modifiers when mapping a batch to desktop actions", () => {
  expect(
    teachingDesktopActions([
      { kind: "pointer", type: "down", button: "left", x: 1, y: 2 },
      { kind: "pointer", type: "up", button: "left", x: 3, y: 4 },
      { kind: "scroll", direction: "right", amount: 3, x: 5, y: 6 },
      { kind: "key", key: "a" },
      { kind: "key", key: "8" },
      { kind: "key", key: "ArrowLeft", modifiers: ["Shift"] },
      { kind: "key", key: "@" },
      { kind: "clipboard", text: "example", sensitive: true },
    ]),
  ).toEqual([
    { kind: "pointer", type: "down", button: "left", x: 1, y: 2 },
    { kind: "pointer", type: "move", button: "left", x: 3, y: 4 },
    { kind: "pointer", type: "up", button: "left", x: 3, y: 4 },
    { kind: "pointer", type: "move", x: 5, y: 6 },
    { kind: "scroll", direction: "right", amount: 3 },
    { kind: "key", key: "a" },
    { kind: "key", key: "8" },
    { kind: "key", key: "Left", modifiers: ["Shift"] },
    { kind: "clipboard", text: "@" },
    { kind: "clipboard", text: "example" },
  ]);
});

it("records the logical point but sends physical X coordinates to the live lesson", () => {
  const gestures = [
    { kind: "pointer", type: "click", x: 2323, y: 1407, button: "left", screenScale: 2 },
    { kind: "scroll", x: 800, y: 100, direction: "up", amount: 2, screenScale: 2 },
    { kind: "pointer", type: "click", x: 801, y: 101, button: "left" },
  ] as const;
  expect(recordingEvents([...gestures], "now")).toMatchObject([
    { x: 1161, y: 703 },
    { x: 400, y: 50 },
    { x: 801, y: 101 },
  ]);
  expect(teachingDesktopActions([...gestures])).toMatchObject([
    { x: 2323, y: 1407 },
    { x: 800, y: 100 },
    { kind: "scroll" },
    { x: 801, y: 101 },
  ]);
});
