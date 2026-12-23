import { describe, expect, it } from "vitest";
import { tapPoint } from "./secondfire-window-point";

describe("tapPoint", () => {
  it("maps a tap against the contained frame and ignores the bars around it", () => {
    const box = { width: 300, height: 100 };
    expect(tapPoint({ x: 150, y: 25 }, box, { width: 600, height: 200 })).toEqual({
      x: 0.5,
      y: 0.25,
    });
    // A square frame in a wide box: bars of 100 on each side.
    const square = { width: 50, height: 50 };
    expect(tapPoint({ x: 100, y: 0 }, box, square)).toEqual({ x: 0, y: 0 });
    expect(tapPoint({ x: 175, y: 50 }, box, square)).toEqual({ x: 0.75, y: 0.5 });
    expect(tapPoint({ x: 50, y: 50 }, box, square)).toBeUndefined();
    expect(tapPoint({ x: 250, y: 50 }, box, square)).toBeUndefined();
    // A wide frame in a tall box: bars above and below.
    expect(
      tapPoint({ x: 50, y: 10 }, { width: 100, height: 200 }, { width: 200, height: 100 }),
    ).toBeUndefined();
    expect(
      tapPoint({ x: 50, y: 100 }, { width: 100, height: 200 }, { width: 200, height: 100 }),
    ).toEqual({ x: 0.5, y: 0.5 });
    expect(tapPoint({ x: 10, y: 10 }, { width: 0, height: 100 }, square)).toBeUndefined();
    expect(tapPoint({ x: 10, y: 10 }, box, { width: 0, height: 0 })).toBeUndefined();
  });
});
