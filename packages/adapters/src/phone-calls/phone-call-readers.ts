import type { PhoneCallFact, PhoneCallLine } from "@secondfire/contracts";
import {
  PhoneCallFact as PhoneCallFactSchema,
  PhoneCallLine as PhoneCallLineSchema,
} from "@secondfire/contracts";
import { readJsonColumn } from "@secondfire/db";
import { z } from "zod";
import { PlanState } from "./callback/plan.js"; // SECONDFIRE: phone-callbacks

export function readPhoneCallLines(call: { id: string; transcript: unknown }): PhoneCallLine[] {
  return readJsonColumn(
    z.array(PhoneCallLineSchema),
    call.transcript,
    { table: "phone_calls", column: "transcript", id: call.id },
    { fallback: [] },
  );
}

export function readPhoneCallFacts(call: { id: string; facts: unknown }): PhoneCallFact[] {
  return readJsonColumn(
    z.array(PhoneCallFactSchema),
    PlanState.safeParse(call.facts).data?.facts ?? call.facts, // SECONDFIRE: phone-callbacks
    { table: "phone_calls", column: "facts", id: call.id },
    { fallback: [] },
  );
}
