import type { ComputerAction, ComputerObservation, ComputerRef } from "@secondfire/adapter-kit";
import { DEFAULT_COMPUTER_SCREEN, modelPoint, modelScreenScale } from "@secondfire/core";
import type { RunContext } from "../../runs/assembly/run-context.js";

export async function modelObservation(frame: ComputerObservation, omitImage: boolean) {
  const { width: logicalWidth, height: logicalHeight } = DEFAULT_COMPUTER_SCREEN;
  const scale = modelScreenScale(frame);
  if (scale === 1) return frame;
  let image = frame.image;
  if (!omitImage) {
    const { default: sharp } = await import("sharp");
    image = await sharp(image, { limitInputPixels: frame.width * frame.height })
      .resize(logicalWidth, logicalHeight)
      .png()
      .toBuffer();
  }
  return {
    ...frame,
    image,
    mimeType: "image/png" as const,
    width: logicalWidth,
    height: logicalHeight,
    cursor: frame.cursor && modelPoint(frame.cursor, scale),
  };
}

type Point = { x: number; y: number };

// Apply the same transform to the purchase probe and the actual press. Never
// mutate model arguments: approval replay and activity history use the original grid.
export async function desktopPoints<T extends ComputerAction | Point>(
  ctx: RunContext,
  computer: ComputerRef,
  items: T[],
): Promise<T[]> {
  if (!items.some((item) => "x" in item && item.x !== undefined)) return items;
  const screen = ctx.state.screen;
  // A resumed approval may be the first call in a fresh run context.
  screen.modelScale ??= modelScreenScale(await ctx.deps.sandbox.observe(computer, ctx.context));
  const scale = screen.modelScale;
  if (scale === 1) return items;
  return items.map((item) =>
    "x" in item && item.x !== undefined && item.y !== undefined
      ? { ...item, x: item.x * scale, y: item.y * scale }
      : item,
  );
}
