import { randomUUID } from "node:crypto";
import type { HeldLease } from "@rakazo/db";
import type { Access, CalendarDeps } from "./calendar.js";
import { calendarAccess, createAppointment, freeSlots } from "./calendar.js";
import { callbackInstructions } from "./callback.prompt.js";
import { callbackTools } from "./callback.tool-definition.js";
import type { Slot, State } from "./plan.js";
import { callbacksEnabled, PlanState } from "./plan.js";
import { correction, matchesQuestion, outcomeLine, questionFor } from "./readback.prompt.js";
import type { Judge, Reviewer } from "./review.js";
import { review, voiced } from "./review.js";
import type { Change } from "./store.js";
import { callbackStore, withoutClaims } from "./store.js";

export function openCallback(
  deps: CalendarDeps & { review?: Reviewer },
  call: {
    id: string;
    userId: string;
    spaceId: string;
    botId: string;
    threadId: string;
    facts: unknown;
  },
  lease: HeldLease,
  signal: AbortSignal,
  notify: (result: string) => void,
) {
  const state =
    (callbacksEnabled() ? PlanState.safeParse(call.facts).data : undefined) ??
    PlanState.parse({
      facts: [],
      plan: { fields: [] },
      answers: [],
      human: false,
      optedOut: false,
    });
  const reviewer = deps.review;
  return new CallbackSession(
    state,
    calendarAccess(deps, call, state.plan, signal),
    callbackStore(deps.prisma, call.id, lease),
    signal,
    notify,
    reviewer ? (input, signal) => reviewer(call, input, signal) : undefined,
    (slots) => withoutClaims(deps.prisma, state.plan.binding!, slots),
  );
}

const replyWindow = 15000;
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
  spoken?: string;
  item?: string;
  last?: number;
  waiting?: () => void;
  confirming?: boolean;
  overlap?: boolean;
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
  private italian = false;
  private partyLines: string[] = [];
  private partial = "";
  private expectedOutcome?: string;
  private stopped = false;
  private changedDuringWrite = false;
  constructor(
    private state: State,
    private access: Access,
    private save: (change: Change) => Promise<boolean>,
    private signal: AbortSignal,
    private notify?: (result: string) => void,
    private judge?: Judge,
    private filter: (slots: Slot[]) => Promise<Slot[]> = async (slots) => slots,
  ) {
    signal.addEventListener("abort", () => this.reset(), { once: true });
    this.italian = state.plan.italian ?? false;
    this.tools = callbackTools(state.plan);
    this.instructions = callbackInstructions(state);
    this.halted = state.human || state.optedOut;
    this.reserved = Boolean(state.booking);
  }
  get silent() {
    return this.busy || !!this.pending?.started;
  }
  reset() {
    this.revision++;
    clearTimeout(this.timer);
    this.pending?.waiting?.();
    this.pending = undefined;
  }
  private ask(slot: Slot, italian: boolean, sameZone: boolean, retry = false) {
    this.italian = italian;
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
  response(result: string) {
    if (
      !["booked", "declined", "not_booked", "uncertain", "unavailable"].includes(result) ||
      !this.state.plan.schedule
    )
      return result;
    this.expectedOutcome = outcomeLine(result, this.italian);
    return JSON.stringify({ result, outcome: this.expectedOutcome });
  }
  async audit(spoken: string) {
    if (!this.state.plan.schedule || this.signal.aborted) return;
    const expected = this.expectedOutcome;
    this.expectedOutcome = undefined;
    if (expected) {
      if (spoken.trim() !== expected) this.notify?.(correction(expected));
      return;
    }
    const status = this.state.booking?.status ?? (this.reserved ? "uncertain" : "not_booked");
    const result = await review(
      this.judge,
      { kind: "outcome", spoken, status, start: this.state.booking?.start },
      this.signal,
    );
    if (result === "wrong" && !this.signal.aborted)
      this.notify?.(
        correction(
          outcomeLine(
            this.state.booking?.status ?? (this.reserved ? "uncertain" : "not_booked"),
            this.italian,
          ),
        ),
      );
  }
  async finish(terminal = true, earlier: string[] = []) {
    if (!terminal || this.stopped) return this.stopped;
    const answer = [...earlier, ...this.partyLines, this.partial].join("\n").trim();
    if (!answer) return false;
    const result =
      answer.length > 16000
        ? ""
        : (await review(this.judge, { kind: "suppression", answer }))
            .trim()
            .toLowerCase()
            .replace(/\.$/, "");
    if (result === "block") await this.handle("stop_callbacks", {});
    if (result !== "clear" && !this.stopped) await this.save({ kind: "unchecked" });
    return this.stopped;
  }
  input(payload: string) {
    if (!this.pending && !this.busy) return;
    if (!voiced(payload)) return;
    if (this.pending && this.pending.heardAt === undefined) this.pending.overlap = true;
    if (this.busy) {
      this.changedDuringWrite = true;
      this.revision++;
    }
  }
  agentAudio() {
    if (this.pending?.heardAt !== undefined && !this.pending.started) this.reset();
  }
  caption(text = "") {
    this.partial = text;
    if (this.busy) this.speaking();
    else if (this.pending && !this.pending.started) this.speaking();
  }
  private expire(target: Readback, ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      if (this.pending !== target) return;
      this.reset();
      const result = await this.doubt(target);
      if (!this.signal.aborted && !this.halted) this.notify?.(this.response(result));
    }, ms);
  }
  played(text: string) {
    const target = this.pending;
    if (!target) return;
    if (target.heardAt !== undefined || target.overlap) return this.reset();
    if (!matchesQuestion(target.question, text, target.slot, target.italian)) return;
    target.heardAt = Date.now();
    target.spoken = text;
    this.readings.set(target.slot.start, target.slot);
    this.expire(target, replyWindow);
  }
  speaking(item?: string) {
    this.revision++;
    if (this.busy) this.changedDuringWrite = true;
    const target = this.pending;
    if (!target?.heardAt || (!target.started && Date.now() - target.heardAt >= replyWindow))
      return this.reset();
    if (target.started && (target.last === undefined || Date.now() - target.last > 650))
      return this.reset();
    target.last = undefined;
    target.item = item;
    target.started = true;
    this.expire(target, 3500);
  }
  party(text: string, began = Date.now(), item?: string) {
    this.partial = "";
    if (text.trim()) this.partyLines.push(text.trim());
    this.revision++;
    const target = this.pending;
    if (
      !target?.started ||
      !target.heardAt ||
      target.item !== item ||
      began + (item ? 300 : 0) < target.heardAt ||
      target.overlap
    )
      return this.reset();
    target.quote = [target.quote, text.trim()].filter(Boolean).join(" ");
    target.last = Date.now();
    target.waiting?.();
    this.expire(target, 1300);
  }
  private async transcript(target: Readback) {
    const nextFragment = () =>
      new Promise<void>((resolve) => {
        const timeout = setTimeout(resolve, 750);
        target.waiting = () => {
          clearTimeout(timeout);
          resolve();
        };
      });
    if (target.quote === undefined) await nextFragment();
    if (target.item && target.quote !== undefined) {
      await new Promise<void>((resolve) => setTimeout(resolve, 350));
      if (target.last === undefined && this.pending === target) await nextFragment();
    }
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
        if (stop) this.stopped = true;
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
        const offers = await this.filter(
          await freeSlots(this.access, schedule, schedule.starts, this.state.plan.calendarZone),
        );
        if (this.signal.aborted || this.revision !== revision) return "retry";
        this.offers = offers;
        return JSON.stringify(offers);
      }
      const slot = this.offers.find((s) => s.start === args.start);
      const target = this.pending;
      if (!slot) {
        this.reset();
        return "unavailable";
      }
      if (name === "read_back") {
        this.reset();
        return this.ask(slot, args.language === "it", args.sameZone === true);
      }
      if (!target || target.confirming) return "new_choice";
      if (!target.heardAt || target.turn !== args.turn || target.slot !== slot) {
        this.reset();
        return this.doubt(target);
      }
      target.confirming = true;
      if (target.quote === undefined || target.item) await this.transcript(target);
      if (this.pending !== target) return "new_choice";
      this.reset();
      if (!target.quote || target.last === undefined) return this.doubt(target);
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
      if (!/\p{L}/u.test(target.quote) || (decision !== "accept" && !unique))
        return this.doubt(target);
      const revision = this.revision;
      const current = () =>
        !this.signal.aborted && revision === this.revision && Date.parse(slot.start) > Date.now();
      this.busy = true;
      this.changedDuringWrite = false;
      try {
        const second = await review(
          this.judge,
          {
            kind: "consent",
            question: target.question,
            spoken: target.spoken,
            answer: target.quote,
          },
          this.signal,
        );
        if (!current()) return "stopped";
        if (second !== decision) return await this.doubt(target);
        this.offers = [];
        const free = await freeSlots(
          this.access,
          schedule,
          [slot.start],
          this.state.plan.calendarZone,
        );
        if (!current()) return "stopped";
        if (!free.length || !(await this.save({ kind: "claim", slot }))) return "unavailable";
        this.reserved = true;
        if (!current()) return "uncertain";
        const offset = this.partyLines.length;
        const created = await createAppointment(
          this.access,
          schedule,
          slot,
          current,
          this.state.plan.title!,
        );
        if (!created) return "uncertain";
        if (this.changedDuringWrite || !current()) {
          if (this.signal.aborted) return "uncertain";
          if (this.partyLines.length === offset)
            await new Promise<void>((resolve) => setTimeout(resolve, 750));
          const answer = this.partyLines.slice(offset).join(" ");
          if (
            answer &&
            (await review(
              this.judge,
              { kind: "withdrawal", question: target.question, answer },
              this.signal,
            )) === "withdraw" &&
            (await created.undo()) &&
            (await this.save({ kind: "withdrawn", slot }))
          ) {
            this.state.doubts = 2;
            this.reserved = false;
            return "not_booked";
          }
          return "uncertain";
        }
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
