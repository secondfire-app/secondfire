import { expect, it } from "vitest";
import { teachingDesktopActions } from "./koala-teaching-input.js";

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
