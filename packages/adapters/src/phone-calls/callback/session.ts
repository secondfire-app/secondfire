import type { HeldLease } from "@rakazo/db";
import type { Access, CalendarDeps } from "./calendar.js";
import { calendarAccess, createAppointment, freeSlots } from "./calendar.js";
import { callbackInstructions } from "./callback.prompt.js";
import { callbackTools } from "./callback.tool-definition.js";
import type { Slot, State } from "./plan.js";
import { callbacksEnabled, PlanState } from "./plan.js";
import type { Change } from "./store.js";
import { callbackStore } from "./store.js";

export function openCallback(
  deps: CalendarDeps,
  call: { id: string; userId: string; spaceId: string; facts: unknown },
  lease: HeldLease,
  signal: AbortSignal,
) {
  if (Array.isArray(call.facts) || !callbacksEnabled()) return;
  const state = PlanState.safeParse(call.facts).data;
  if (!state) return;
  return new CallbackSession(
    state,
    calendarAccess(deps, call, state.plan, signal),
    callbackStore(deps.prisma, call.id, lease),
    signal,
  );
}

type Readback = { slot: Slot; heardAt?: number; quote?: string; started?: boolean };
export class CallbackSession {
  readonly tools;
  readonly instructions;
  private offers: Slot[] = [];
  private pending?: Readback;
  private revision = 0;
  private halted: boolean;
  private busy = false;
  private reserved: boolean;
  constructor(
    private state: State,
    private access: Access,
    private save: (change: Change) => Promise<boolean>,
    private signal: AbortSignal,
  ) {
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
    this.pending = undefined;
  }
  played(text: string) {
    const target = this.pending;
    if (!target) return;
    if (target.heardAt !== undefined || text.trim() !== target.slot.label) return this.reset();
    target.heardAt = Date.now();
  }
  speaking() {
    this.revision++;
    const target = this.pending;
    if (!target?.heardAt || target.quote !== undefined || target.started) return this.reset();
    target.started = true;
  }
  party(text: string) {
    this.revision++;
    if (!this.pending?.heardAt || this.pending.quote !== undefined) return this.reset();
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
      if (name === "read_back") {
        this.pending = { slot };
        return slot.label;
      }
      if (
        !target ||
        target.slot !== slot ||
        !target.heardAt ||
        Date.now() - target.heardAt > 30000 ||
        args.affirmative !== true ||
        !target.quote ||
        target.quote !== args.quote ||
        !target.quote.split(/[^0-9:]+/).includes(slot.time) ||
        !/\p{L}/u.test(target.quote) ||
        /\d/.test(target.quote.replace(slot.time, ""))
      )
        return "repeat_readback";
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
