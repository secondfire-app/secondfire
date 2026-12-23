import { z } from "zod";

export const TEACH_INPUT_BATCH_SIZE = 12;
const button = z.enum(["left", "right"]);
const coordinate = z.number().int().min(0).max(16_384);
const point = { x: coordinate, y: coordinate, screenScale: z.literal(2).optional() };

export const teachInputBatchSchema = z.object({
  skillId: z.string().min(1).max(128),
  streamId: z.uuid(),
  sequence: z.number().int().min(1).max(1_000_000),
  queuedMs: z.number().int().min(0).max(60_000).optional(),
  gestures: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({
          kind: z.literal("key"),
          key: z.string().min(1).max(64),
          modifiers: z
            .array(z.enum(["Shift", "Control", "Alt", "Super"]))
            .max(4)
            .optional(),
        }),
        z.object({
          kind: z.literal("pointer"),
          ...point,
          button,
          type: z.enum(["move", "down", "up", "click"]),
        }),
        z.object({
          kind: z.literal("scroll"),
          ...point,
          direction: z.enum(["up", "down", "left", "right"]),
          amount: z.number().int().min(1).max(20),
        }),
        z.object({
          kind: z.literal("clipboard"),
          text: z.string().max(16_384),
          sensitive: z.literal(true),
        }),
      ]),
    )
    .min(1)
    .max(TEACH_INPUT_BATCH_SIZE)
    .refine(
      (gestures) => gestures.length === 1 || gestures.every(({ kind }) => kind !== "clipboard"),
    ),
});

export type TeachInputBatch = z.infer<typeof teachInputBatchSchema>;
export type TeachGesture = TeachInputBatch["gestures"][number];
