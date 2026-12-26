import { randomUUID } from "node:crypto";
import type { HeldLease } from "@rakazo/db";
import type { Access, CalendarDeps } from "./calendar.js";
import { calendarAccess, createAppointment, freeSlots } from "./calendar.js";
import { callbackInstructions } from "./callback.prompt.js";
import { callbackTools } from "./callback.tool-definition.js";
import type { Slot, State } from "./plan.js";
import { callbacksEnabled, PlanState } from "./plan.js";
import { questionFor } from "./readback.prompt.js";
import type { Change } from "./store.js";
import { callbackStore } from "./store.js";

export function openCallback(
  deps: CalendarDeps,
  call: { id: string; userId: string; spaceId: string; facts: unknown },
  lease: HeldLease,
  signal: AbortSignal,
  notify: (result: string) => void,
) {
  if (Array.isArray(call.facts) || !callbacksEnabled()) return;
  const state = PlanState.safeParse(call.facts).data;
  if (!state) return;
  return new CallbackSession(
    state,
    calendarAccess(deps, call, state.plan, signal),
    callbackStore(deps.prisma, call.id, lease),
    signal,
    notify,
  );
}

const replyWindow = 15000;
function words(text: string) {
  return text.toLowerCase().replace(/[.,!?’'\s]/gu, "");
}
function reference(slot: Slot, period: boolean) {
  const hour = Number(slot.time.slice(0, 2));
  return period
    ? new Date(slot.label.slice(0, 10)).getUTCDay() +
        ":" +
        (hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening")
    : (hour % 12) + slot.time.slice(2);
}
type Readback = {
  slot: Slot;
  italian: boolean;
  sameZone: boolean;
  turn: string;
  question: string;
  heardAt?: number;
  quote?: string;
  started?: boolean;
};
export class CallbackSession {
  readonly tools;
  readonly instructions;
  private offers: Slot[] = [];
  private pending?: Readback;
  private readings = new Map<string, Slot>();
  private timer?: ReturnType<typeof setTimeout>;
  private revision = 0;
  private halted: boolean;
  private busy = false;
  private reserved: boolean;
  constructor(
    private state: State,
    private access: Access,
    private save: (change: Change) => Promise<boolean>,
    private signal: AbortSignal,
    private notify?: (result: string) => void,
  ) {
    signal.addEventListener("abort", () => this.reset(), { once: true });
    this.tools = callbackTools(state.plan);
    this.instructions = callbackInstructions(state);
    this.halted = state.human || state.optedOut;
    this.reserved = Boolean(state.booking);
  }
  get silent() {
    return this.busy || this.pending?.quote !== undefined;
  }
  reset() {
    this.revision++;
    clearTimeout(this.timer);
    this.pending = undefined;
  }
  private ask(slot: Slot, italian: boolean, sameZone: boolean, retry = false) {
    const turn = randomUUID();
    const question = questionFor(
      slot,
      this.state.plan.schedule!.timeZone,
      italian,
      sameZone,
      retry,
    );
    this.pending = { slot, italian, sameZone, turn, question };
    return JSON.stringify({ turn, question });
  }
  private async doubt(target: Readback) {
    this.busy = true;
    const revision = this.revision;
    try {
      this.state.doubts = (this.state.doubts ?? 0) + 1;
      if (
        !(await this.save({ kind: "doubt" })) ||
        this.state.doubts >= 2 ||
        revision !== this.revision ||
        this.signal.aborted
      )
        return "not_booked";
      return this.ask(target.slot, target.italian, target.sameZone, true);
    } catch {
      this.state.doubts = 2;
      return "not_booked";
    } finally {
      this.busy = false;
    }
  }
  agentAudio() {
    if (this.pending?.heardAt !== undefined) this.reset();
  }
  caption() {
    if (this.pending && !this.pending.started) this.speaking();
  }
  played(text: string) {
    const target = this.pending;
    if (!target) return;
    if (target.heardAt !== undefined || words(text) !== words(target.question)) return this.reset();
    target.heardAt = Date.now();
    this.readings.set(target.slot.start, target.slot);
    this.timer = setTimeout(async () => {
      if (this.pending !== target) return;
      this.reset();
      const result = await this.doubt(target);
      if (!this.signal.aborted && !this.halted) this.notify?.(result);
    }, replyWindow);
  }
  speaking() {
    this.revision++;
    const target = this.pending;
    if (!target?.heardAt || target.quote !== undefined || target.started) return this.reset();
    target.started = true;
  }
  party(text: string, began = Date.now()) {
    this.revision++;
    if (
      !this.pending?.started ||
      !this.pending.heardAt ||
      began < this.pending.heardAt ||
      this.pending.quote !== undefined
    )
      return this.reset();
    this.pending.quote = text.trim();
  }
  async handle(name: string, args: Record<string, unknown>) {
    if (!this.tools.some((t) => t.name === name)) return;
    if (this.signal.aborted && name !== "stop_callbacks" && name !== "request_person")
      return "stopped";
    try {
      if (name === "stop_callbacks" || name === "request_person") {
        this.reset();
        this.halted = true;
        const stop = name === "stop_callbacks";
        if (!(await this.save({ kind: stop ? "stop" : "human" }))) return "unavailable";
        return stop
          ? "blocked"
          : JSON.stringify({ recorded: true, promise: this.state.plan.humanReply ?? null });
      }
      if (this.halted || this.busy) return "stopped";
      if (name === "save_answer") {
        this.reset();
        const index = this.state.plan.fields.findIndex((f) => f.name === args.field);
        const value = args.value;
        if (
          index < 0 ||
          (value !== null &&
            (typeof value !== this.state.plan.fields[index]!.type ||
              (typeof value === "string" && (!value.trim() || value.length > 200)) ||
              (typeof value === "number" && !Number.isFinite(value))))
        )
          return "invalid";
        return (await this.save({
          kind: "answer",
          index,
          value: value as State["answers"][number],
        }))
          ? "recorded"
          : "unavailable";
      }
      const schedule = this.state.plan.schedule;
      if (!schedule || this.reserved) return this.state.booking?.status ?? "uncertain";
      if ((this.state.doubts ?? 0) >= 2) return "not_booked";
      if (name === "available_times") {
        this.reset();
        this.offers = [];
        const revision = this.revision;
        const offers = await freeSlots(this.access, schedule);
        if (this.signal.aborted || this.revision !== revision) return "retry";
        this.offers = offers;
        return JSON.stringify(offers);
      }
      const slot = this.offers.find((s) => s.start === args.start);
      const target = this.pending;
      this.reset();
      if (!slot) return "unavailable";
      if (name === "read_back")
        return this.ask(slot, args.language === "it", args.sameZone === true);
      if (
        !target ||
        target.slot !== slot ||
        !target.heardAt ||
        target.turn !== args.turn ||
        target.quote === undefined ||
        target.quote !== args.quote
      )
        return "new_choice";
      const decision = args.decision;
      if (decision === "decline") return "declined";
      if (decision === "change" || decision === "unrelated" || decision === "speaker_changed")
        return "new_choice";
      const period = decision === "period";
      const unique =
        (period || decision === "clock") &&
        ![...this.readings.values()].some(
          (other) =>
            other.start !== slot.start && reference(other, period) === reference(slot, period),
        );
      if (
        Date.now() - target.heardAt >= replyWindow ||
        !/\p{L}/u.test(target.quote) ||
        (decision !== "accept" && !unique)
      )
        return this.doubt(target);
      const revision = this.revision;
      const current = () =>
        !this.signal.aborted && revision === this.revision && Date.parse(slot.start) > Date.now();
      this.busy = true;
      this.offers = [];
      try {
        const free = await freeSlots(this.access, schedule, [slot.start]);
        if (!current()) return "stopped";
        if (!free.length || !(await this.save({ kind: "claim", slot }))) return "unavailable";
        this.reserved = true;
        if (!current() || !(await createAppointment(this.access, schedule, slot, current)))
          return "uncertain";
        if (!(await this.save({ kind: "booked", slot }))) return "uncertain";
        this.state.booking = { start: slot.start, status: "booked" };
        return "booked";
      } finally {
        this.busy = false;
      }
    } catch {
      return name === "confirm_time" && this.reserved ? "uncertain" : "unavailable";
    }
  }
}
