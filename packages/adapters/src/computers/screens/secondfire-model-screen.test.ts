import type { ComputerRef } from "@secondfire/adapter-kit";
import { describe, expect, it } from "vitest";
import type { RunContext } from "../../runs/assembly/run-context.js";
import { computerObservation } from "./computer-support.js";
import { observationToolResult, parseComputerActions } from "./computer-tools.js";
import { desktopPoints } from "./secondfire-model-screen.js";

describe("model screenshot coordinates", () => {
  it("finds a target in the model's PNG and maps the same point for purchase checks and input", async () => {
    const { default: sharp } = await import("sharp");
    const width = 2560;
    const height = 1600;
    const image = await sharp({ create: { width, height, channels: 3, background: "white" } })
      .composite([
        {
          input: { create: { width: 80, height: 48, channels: 3, background: "black" } },
          left: 2260,
          top: 1380,
        },
      ])
      .png()
      .toBuffer();
    const frame = computerObservation(image, {
      width,
      height,
      mimeType: "image/png",
      cursor: { x: 2559, y: 1599 },
    });
    const result = await observationToolResult(frame);
    expect(result.details).toMatchObject({ width: 1280, height: 800, cursor: { x: 1279, y: 799 } });
    const picture = result.content.find((part) => part.type === "image");
    if (!picture) throw new Error("Missing model screenshot");
    const { data, info } = await sharp(Buffer.from(picture.data, "base64"))
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([1280, 800]);
    const first = data.indexOf(0);
    const last = data.lastIndexOf(0);
    // Find the centre from the dark pixel bounds, without relying on the input cursor.
    const x = Math.round(((first % info.width) + (last % info.width)) / 2);
    const y = Math.round((Math.floor(first / info.width) + Math.floor(last / info.width)) / 2);
    const screen = {};
    let observations = 0;
    const ctx = {
      state: { screen },
      deps: {
        sandbox: {
          observe: async () => {
            observations++;
            return frame;
          },
        },
      },
    } as unknown as RunContext;
    const computer = { id: "local" } as ComputerRef;
    const points = [{ x, y }];
    const actions = parseComputerActions([
      { kind: "click", x, y, double: true },
      { kind: "scroll", x, y, direction: "up" },
      { kind: "scroll", direction: "down" },
    ]);
    const probe = await desktopPoints(ctx, computer, points);
    const physical = await desktopPoints(ctx, computer, actions);
    expect(probe).toEqual([{ x: 2300, y: 1404 }]);
    expect(physical).toMatchObject([probe[0], probe[0], probe[0], { direction: "down" }]);
    expect(physical[3]).not.toHaveProperty("x");
    expect(points[0]).toEqual({ x: 1150, y: 702 });
    expect(actions[0]).toMatchObject(points[0]!);
    expect(observations).toBe(1);
  });

  it("keeps the original coordinate grid on older images", async () => {
    const ctx = { state: { screen: { modelScale: 1 } } } as RunContext;
    const points = [{ x: 900, y: 550 }];
    expect(await desktopPoints(ctx, {} as ComputerRef, points)).toEqual(points);
  });
});
