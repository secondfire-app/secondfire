import { PhoneCallFact as PhoneCallFactSchema } from "@secondfire/contracts";
import { displayPhoneNumber } from "@secondfire/core";
import { z } from "zod";

import { CallbackPlan, callbacksEnabled } from "./callback/plan.js"; // SECONDFIRE: phone-callbacks
import { destinationLabel, phoneDestination } from "./secondfire-destinations.js"; // SECONDFIRE: phone-destinations

const MAX_FACTS = 12;

export const PlaceCallInput = z.object({
  callback: CallbackPlan.optional(), // SECONDFIRE: phone-callbacks
  to: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(80),
  goal: z.string().trim().min(1).max(600),
  facts: z.array(PhoneCallFactSchema).max(MAX_FACTS).default([]),
  /** A language name, such as "Spanish": it goes into the call agent's instructions. */
  language: z
    .string()
    .trim()
    .regex(/^[\p{L} -]{2,35}$/u)
    .optional(),
});
export type PlaceCallInput = z.infer<typeof PlaceCallInput>;

/** The approved request, normalized: what the approval card shows is exactly what is called. */
export function canonicalPlaceCall(args: unknown): PlaceCallInput | { error: string } {
  const parsed = PlaceCallInput.safeParse(args);
  if (!parsed.success) {
    return { error: "place_call needs to, name, goal, and at most 12 facts as {label, value}." };
  }
  // SECONDFIRE: phone-callbacks
  if (parsed.data.callback && !callbacksEnabled())
    return { error: "Requested callbacks are disabled." };
  const number = phoneDestination(parsed.data.to); // SECONDFIRE: phone-destinations
  if ("error" in number) return number;
  return { ...parsed.data, to: number.number };
}

/** Lines for the approval card: who is called, what for, and what it may say. */
export function placeCallCardSummary(
  input: PlaceCallInput,
  maxCallMinutes: number,
  newLine: boolean,
) {
  return {
    title: `Call ${input.name} at ${destinationLabel(input.to, displayPhoneNumber(input.to))}?`, // SECONDFIRE: phone-destinations
    lines: [
      `Goal: ${input.goal}`,
      ...(input.language ? [`Speaks ${input.language}`] : []),
      ...input.facts.map((fact) => `May share ${fact.label}: ${fact.value}`),
      "Says it is an AI assistant calling for you. The call is transcribed.",
      `Hangs up after ${maxCallMinutes} minutes at most.`,
      ...(newLine ? ["Sets up a phone number for your calls."] : []),
    ],
  };
}
