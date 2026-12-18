import { describe, expect, it } from "vitest";
import { tapPoint } from "./koala-window-point";

describe("tapPoint", () => {
  it("turns a tap on the shown frame into fractions of the window", () => {
    expect(tapPoint({ x: 150, y: 25 }, { width: 300, height: 100 })).toEqual({ x: 0.5, y: 0.25 });
    expect(tapPoint({ x: -4, y: 120 }, { width: 300, height: 100 })).toEqual({ x: 0, y: 1 });
    expect(tapPoint({ x: 10, y: 10 }, { width: 0, height: 100 })).toBeUndefined();
  });
});
