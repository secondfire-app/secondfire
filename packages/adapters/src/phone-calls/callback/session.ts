import { randomUUID } from "node:crypto";
import type { HeldLease } from "@secondfire/db";
import { getLogger } from "@secondfire/logging";
import type { Access, CalendarDeps } from "./calendar.js";
import { calendarAccess, createAppointment, freeSlots } from "./calendar.js";
import { callbackInstructions } from "./callback.prompt.js";
import { callbackTools } from "./callback.tool-definition.js";
import type { Slot, State } from "./plan.js";
import { callbacksEnabled, PlanState } from "./plan.js";
import {
  correction,
  matchesQuestion,
  outcomeLine,
  questionFor,
  sameOutcome,
  waitingLine,
} from "./readback.prompt.js";
import type { Judge, Reviewer } from "./review.js";
import { review, SpeechWindow, suppressionReview } from "./review.js";
import type { Change } from "./store.js";
import { callbackStore, withoutClaims } from "./store.js";

function callbackState(facts: unknown) {
  return (
    (callbacksEnabled() ? PlanState.safeParse(facts).data : undefined) ??
    PlanState.parse({
      facts: [],
      plan: { fields: [] },
      answers: [],
      human: false,
      optedOut: false,
    })
  );
}

/** The tools a call's plan adds, known before anyone is dialed. */
export function callbackToolsFor(facts: unknown) {
  return callbackTools(callbackState(facts).plan);
}

/** A voice engine without mixed types sends every answer as text. */
function plainAnswer(value: unknown, type: string | undefined) {
  if (typeof value !== "string") return value;
  const text = value.trim();
  if (text === "null") return null;
  if (type === "number" && /^-?\d+(\.\d+)?$/.test(text)) return Number(text);
  if (type === "boolean" && (text === "true" || text === "false")) return text === "true";
  return value;
}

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
  const state = callbackState(call.facts);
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
  fragments?: Map<string, string | undefined>;
  mismatch?: boolean;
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
  private callerSpeaking = false;
  private lastSound = 0;
  private sound = new SpeechWindow();
  private interruptedReadback = false;
  private incompleteQuestions = 0;
  private pendingWithdrawal?: Promise<void>;

  private bookedTurn?: string;
  private lateReview?: Promise<void>;
  private pendingLines: string[] = [];
  private reviewChanges() {
    if (!this.lateReview)
      this.lateReview = Promise.resolve()
        .then(async () => {
          while (this.pendingLines.length)
            await this.checkChange(this.pendingLines.splice(0).join("\n"));
        })
        .catch(() => {
          getLogger().warn("Callback change review failed");
        })
        .finally(() => {
          this.lateReview = undefined;
          if (this.pendingLines.length) this.reviewChanges();
        });
  }
  private speechDone?: () => void;
  private reconfirm?: { slot: Slot; undo: () => Promise<boolean> | undefined };
  private waitingAudio = false;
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
    return !this.waitingAudio && (this.busy || !!this.pending?.started);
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
    this.sound.clear();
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
  private interruptQuestion() {
    this.reset();
    if (++this.incompleteQuestions >= 3) void this.stopForNoise();
  }
  private async stopForNoise() {
    this.halted = true;
    const saved = await this.save({ kind: "human" }).catch(() => false);
    if (saved) this.state.human = true;
    if (!this.signal.aborted && !this.stopped)
      this.notify?.(this.response(saved ? "call_back" : "not_booked"));
  }
  private async noisyReadback(target: Readback) {
    this.interruptedReadback = true;
    if (!this.reconfirm && ++this.incompleteQuestions >= 3) return this.stopForNoise();
    const result = this.reconfirm ? await this.reportUncertain() : await this.doubt(target);
    if (this.halted || this.signal.aborted) return;
    if (result === "not_booked" && this.state.doubts === 2) return this.stopForNoise();
    this.notify?.(this.response(result));
  }
  private async reportUncertain() {
    const booking = this.state.booking;
    if (booking?.needsReview) return "uncertain";
    if (!booking || !(await this.save({ kind: "check_booking" }).catch(() => false)))
      return "unreported";
    booking.needsReview = true;
    return "uncertain";
  }
  private async reviewDelayed(answer: string, saved: NonNullable<CallbackSession["reconfirm"]>) {
    this.busy = true;
    try {
      const verdict = await review(this.judge, {
        kind: "withdrawal",
        answer,
        start: saved.slot.start,
      });
      let result: string;
      if (
        verdict.trim().toLowerCase().replace(/\.$/, "") === "withdraw" &&
        (await saved.undo()?.catch(() => false)) &&
        (await this.save({ kind: "withdrawn", slot: saved.slot }).catch(() => false))
      ) {
        this.state.doubts = 2;
        delete this.state.booking;
        this.reserved = false;
        result = "not_booked";
      } else result = await this.reportUncertain();
      if (!this.signal.aborted && !this.halted) this.notify?.(this.response(result));
    } finally {
      this.busy = false;
    }
  }
  private async checkChange(answer: string) {
    const booking = this.state.booking;
    if (!booking || booking.changeRequested) return;
    const verdict = await review(this.judge, { kind: "withdrawal", answer, start: booking.start });
    const decision = verdict.trim().toLowerCase().replace(/\.$/, "");
    if (decision !== "withdraw") {
      if (decision !== "ok" && (await this.save({ kind: "check_booking" })))
        booking.needsReview = true;
      return;
    }
    if ((await this.flagChange()) && !this.signal.aborted && !this.stopped)
      this.notify?.(this.response("change_requested"));
  }
  private async flagChange() {
    const booking = this.state.booking;
    if (!booking || booking.changeRequested || !(await this.save({ kind: "change_requested" })))
      return false;
    booking.changeRequested = true;
    this.state.human = true;
    return true;
  }
  response(result: string) {
    if (
      ![
        "call_back",
        "change_requested",
        "booked",
        "declined",
        "not_booked",
        "uncertain",
        "unreported",
        "unavailable",
      ].includes(result) ||
      !this.state.plan.schedule
    )
      return result;
    this.expectedOutcome = outcomeLine(
      result,
      this.italian,
      result === "call_back" ? this.state.plan.noiseReply : this.state.plan.changeReply,
    );
    return JSON.stringify({ result, outcome: this.expectedOutcome });
  }
  async audit(spoken: string) {
    this.waitingAudio = false;
    if (!this.state.plan.schedule || this.signal.aborted) return;
    if (sameOutcome(waitingLine(this.italian), spoken)) return;
    const expected = this.expectedOutcome;
    this.expectedOutcome = undefined;
    if (expected) {
      if (!sameOutcome(expected, spoken)) this.notify?.(correction(expected));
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
            status === "uncertain" && !this.state.booking?.needsReview ? "unreported" : status,
            this.italian,
          ),
        ),
      );
  }
  async finish(terminal = true, earlier: string[] = []) {
    await this.pendingWithdrawal;
    await this.lateReview;
    if (!terminal || this.stopped) return this.stopped;
    const answer = [...earlier, ...this.partyLines, this.partial].join("\n").trim();
    if (!answer) return false;
    const result = await suppressionReview(this.judge, answer);
    if (result === "unchecked") return false;
    if (result === "block") await this.handle("stop_callbacks", {});
    if (result !== "clear" && !this.stopped) await this.save({ kind: "unchecked" });
    return this.stopped;
  }
  input(payload: string) {
    const reading = !!this.pending && this.pending.heardAt === undefined && !this.busy;
    if (!this.state.plan.schedule) return;
    if (this.interruptedReadback && Date.now() - this.lastSound >= 160)
      this.interruptedReadback = false;
    if (!this.sound.add(payload, this.busy, reading && !this.interruptedReadback)) return;
    if (this.busy && this.sound.samples > 1280) this.callerSpeaking = true;
    if (reading && this.pending && this.sound.samples > 1280) this.pending.overlap = true;
    this.lastSound = Date.now();
    this.waitingAudio = false;
  }
  agentAudio() {
    this.interruptedReadback = false;
    if (this.pending?.heardAt !== undefined && !this.pending.started) this.reset();
  }
  caption(text = "") {
    this.partial = text;
    if (this.busy && !this.pending) this.speaking();
    else if (this.pending && !this.pending.started) this.speaking();
  }
  private expire(target: Readback, ms: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      if (this.pending !== target) return;
      this.reset();
      const result = this.reconfirm ? await this.reportUncertain() : await this.doubt(target);
      if (!this.signal.aborted && !this.halted) this.notify?.(this.response(result));
    }, ms);
  }
  played(text: string) {
    const target = this.pending;
    if (!target) return;
    if (target.overlap) {
      this.reset();
      void this.noisyReadback(target);
      return;
    }
    this.interruptedReadback = false;
    if (target.heardAt !== undefined) return this.reset();
    if (!matchesQuestion(target.question, text, target.slot, target.italian)) {
      target.mismatch = true;
      this.expire(target, replyWindow);
      return;
    }
    target.mismatch = false;
    this.sound.clear();
    target.heardAt = Date.now();
    target.spoken = text;
    this.readings.set(target.slot.start, target.slot);
    this.expire(target, replyWindow);
  }
  speaking(item?: string) {
    this.waitingAudio = false;
    this.callerSpeaking = true;
    const target = this.pending;
    if (this.interruptedReadback || (this.busy && !target)) return;
    this.revision++;
    if (target?.overlap) {
      this.reset();
      void this.noisyReadback(target);
      return;
    }
    if (target?.mismatch) return;
    if (target && !target.heardAt && !this.reconfirm) {
      return this.interruptQuestion();
    }
    if (!target?.heardAt || (!target.started && Date.now() - target.heardAt >= replyWindow))
      return this.reset();
    if (
      target.started &&
      (target.last === undefined ? !item || !target.item : Date.now() - target.last > 650)
    )
      return this.reset();
    if (item) {
      target.fragments ??= new Map();
      if (target.fragments.has(item)) return;
      target.fragments.set(item, undefined);
    }
    target.last = undefined;
    target.item = item;
    target.started = true;
    this.expire(target, 3500);
  }
  party(text: string, began = Date.now(), item?: string) {
    if (this.busy && this.callerSpeaking && !text.trim()) return;
    this.partial = "";
    this.callerSpeaking = false;
    this.sound.clear();
    this.speechDone?.();
    if (text.trim()) this.partyLines.push(text.trim());
    if (
      text.trim() &&
      this.reconfirm &&
      (!this.pending?.started ||
        (item && !this.pending.fragments?.has(item)) ||
        began + (item ? 300 : 0) < this.pending.heardAt!)
    ) {
      const saved = this.reconfirm;
      this.reconfirm = undefined;
      this.reset();
      this.pendingWithdrawal = this.reviewDelayed(text, saved);
      return;
    }
    if (text.trim() && this.state.booking?.status === "booked") {
      this.pendingLines.push(text.trim());
      this.reviewChanges();
    }
    const target = this.pending;
    if (this.interruptedReadback) {
      this.interruptedReadback = false;
      return;
    }
    if (this.busy && !target) return;
    this.revision++;
    if (target && !target.heardAt && !target.mismatch && !this.reconfirm && text.trim())
      return this.interruptQuestion();
    if (target?.mismatch) {
      this.expire(target, 3000);
      return;
    }
    if (
      !target?.started ||
      !target.heardAt ||
      began + (item ? 300 : 0) < target.heardAt ||
      target.overlap
    )
      return this.reset();
    if (item) {
      const fragments = target.fragments;
      if (!fragments?.has(item) || fragments.get(item) !== undefined) return this.reset();
      fragments.set(item, text.trim());
      if ([...fragments.values()].includes(undefined)) return;
      target.quote = [...fragments.values()].join(" ").trim();
    } else {
      if (target.item) return this.reset();
      target.quote = [target.quote, text.trim()].filter(Boolean).join(" ");
    }
    target.last = Date.now();
    target.waiting?.();
    this.expire(target, 3000);
  }
  private async transcript(target: Readback) {
    if (target.last !== undefined) return;
    await new Promise<void>((resolve) => {
      const timeout = setTimeout(resolve, 750);
      target.waiting = () => {
        clearTimeout(timeout);
        resolve();
      };
    });
  }
  private agrees(raw: unknown, slot: Slot) {
    if (typeof raw !== "string") return false;
    const decision = raw.trim().toLowerCase().replace(/\.$/, "");
    if (decision === "accept") return true;
    const period = decision === "period";
    return (
      (period || decision === "clock") &&
      ![...this.readings.values()].some(
        (other) =>
          other.start !== slot.start && reference(other, period) === reference(slot, period),
      )
    );
  }
  private async followUp(offset: number, question: string) {
    // A check can finish between two 20 ms frames of the same utterance.
    if (!this.callerSpeaking && this.sound.samples && Date.now() - this.lastSound < 800) {
      await new Promise<void>((resolve) => setTimeout(resolve, 60));
      if (!this.callerSpeaking && this.sound.samples > 160)
        await new Promise<void>((resolve) => setTimeout(resolve, 480));
    }
    if (this.callerSpeaking && !this.signal.aborted)
      await new Promise<void>((resolve) => {
        const done = () => {
          clearTimeout(timer);
          this.speechDone = undefined;
          this.signal.removeEventListener("abort", done);
          resolve();
        };
        const timer = setTimeout(done, 3200);
        this.speechDone = done;
        this.signal.addEventListener("abort", done, { once: true });
      });
    const count = this.partyLines.length;
    const answer = [...this.partyLines.slice(offset), this.partial].join(" ").trim();
    if (this.callerSpeaking) return { count, verdict: "unclear" };
    if (!answer) return { count, verdict: "ok" };
    const verdict = await review(this.judge, { kind: "withdrawal", question, answer }, this.signal);
    if (this.callerSpeaking || this.partyLines.length !== count)
      return { count: this.partyLines.length, verdict: "unclear" };
    return { count, verdict: verdict.trim().toLowerCase().replace(/\.$/, "") };
  }
  private async resolveWritten(target: Readback, decision: unknown, clearPlayback?: () => void) {
    const saved = this.reconfirm!;
    this.reconfirm = undefined;
    this.busy = true;
    try {
      if (!target.heardAt) return "uncertain";
      clearPlayback?.();
      await this.transcript(target);
      if (target.item) await new Promise<void>((resolve) => setTimeout(resolve, 350));
      if (this.pending !== target || target.last === undefined || !target.quote) return "uncertain";
      const revision = this.revision;
      const declined = decision === "decline" || decision === "change";
      const result = await review(
        this.judge,
        {
          kind: declined ? "withdrawal" : "consent",
          question: target.question,
          spoken: target.spoken,
          answer: target.quote,
        },
        this.signal,
      );
      if (this.signal.aborted || revision !== this.revision || this.halted || this.callerSpeaking)
        return "uncertain";
      const slot = target.slot;
      if (
        declined &&
        result.trim().toLowerCase().replace(/\.$/, "") === "withdraw" &&
        (await saved.undo()) &&
        (await this.save({ kind: "withdrawn", slot }))
      ) {
        this.state.doubts = 2;
        delete this.state.booking;
        this.reserved = false;
        return "not_booked";
      }
      if (
        this.agrees(decision, slot) &&
        this.agrees(result, slot) &&
        (await this.save({ kind: "booked", slot }))
      ) {
        this.bookedTurn = target.turn;
        this.state.booking = { start: slot.start, status: "booked" };
        return "booked";
      }
      return "uncertain";
    } finally {
      this.reset();
      this.busy = false;
    }
  }
  /** The arguments of a voice engine that sends every answer as text. */
  typed(args: Record<string, unknown>) {
    const field = this.state.plan.fields.find(({ name }) => name === args.field);
    return "value" in args ? { ...args, value: plainAnswer(args.value, field?.type) } : args;
  }
  async handle(name: string, args: Record<string, unknown>, clearPlayback?: () => void) {
    const result = await this.perform(name, args, clearPlayback);
    return result === "uncertain" ? this.reportUncertain() : result;
  }
  private async perform(name: string, args: Record<string, unknown>, clearPlayback?: () => void) {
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
      if (name === "confirm_time" && this.pending && this.pending.turn !== args.turn)
        return "stale";
      if (name === "confirm_time" && this.state.booking?.status === "booked") {
        await this.lateReview;
        if (
          this.state.booking.changeRequested ||
          args.turn !== this.bookedTurn ||
          args.start !== this.state.booking.start
        )
          return "stale";
        if (args.decision === "decline" || args.decision === "change")
          return (await this.flagChange()) ? "change_requested" : "uncertain";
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
      if (
        this.reconfirm &&
        this.pending &&
        name === "confirm_time" &&
        args.start === this.pending.slot.start
      )
        return await this.resolveWritten(this.pending, args.decision, clearPlayback);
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
      if (!target.heardAt || target.slot !== slot) {
        this.reset();
        return this.doubt(target);
      }
      target.confirming = true;
      clearPlayback?.();
      const decision = args.decision;
      if (decision === "decline") {
        this.reset();
        return "declined";
      }
      if (decision === "change" || decision === "unrelated" || decision === "speaker_changed") {
        this.reset();
        return "new_choice";
      }
      this.busy = true;
      const filler = setTimeout(() => {
        if (
          this.signal.aborted ||
          this.halted ||
          this.callerSpeaking ||
          Date.now() - this.lastSound < 300 ||
          (this.pending?.last === undefined && this.pending)
        )
          return;
        this.waitingAudio = true;
        this.notify?.(JSON.stringify({ waiting: waitingLine(target.italian) }));
      }, 1200);
      try {
        let offset = 0;
        let revision = this.revision;
        for (;;) {
          if (target.last === undefined) await this.transcript(target);
          if (this.pending !== target) return "stopped";
          if (
            !target.quote ||
            target.last === undefined ||
            !/\p{L}/u.test(target.quote) ||
            !this.agrees(decision, slot)
          ) {
            this.reset();
            return await this.doubt(target);
          }
          clearTimeout(this.timer);
          offset = this.partyLines.length;
          const version = this.revision;
          // Speculate only on reads. New speech invalidates both results before a claim.
          const check = Promise.all([
            review(
              this.judge,
              {
                kind: "consent",
                question: target.question,
                spoken: target.spoken,
                answer: target.quote,
              },
              this.signal,
            ),
            freeSlots(this.access, schedule, [slot.start], this.state.plan.calendarZone).catch(
              () => null,
            ),
          ]);
          if (target.item) await new Promise<void>((resolve) => setTimeout(resolve, 350));
          if (this.pending !== target) return "stopped";
          if (target.item && version !== this.revision) continue;
          this.reset();
          revision = this.revision;
          const [second, free] = await check;
          if (this.signal.aborted || this.halted || revision !== this.revision) return "stopped";
          if (!this.agrees(second, slot)) return await this.doubt(target);
          if (!free?.length) return "unavailable";
          break;
        }
        const current = () =>
          !this.signal.aborted &&
          !this.halted &&
          revision === this.revision &&
          Date.parse(slot.start) > Date.now();
        const { count: checked, verdict } = await this.followUp(offset, target.question);
        if (!current() || this.partyLines.length !== checked) return "stopped";
        if (verdict !== "ok") return verdict === "withdraw" ? "stopped" : await this.doubt(target);
        if (!(await this.save({ kind: "claim", slot }))) return "unavailable";
        this.offers = [];
        this.reserved = true;
        this.state.booking = { start: slot.start, status: "uncertain" };
        if (!current()) return "uncertain";
        const created = await createAppointment(
          this.access,
          schedule,
          slot,
          current,
          this.state.plan.title!,
        );
        if (!created || !current()) return "uncertain";
        const { count, verdict: change } = await this.followUp(checked, target.question);
        if (!current() || this.partyLines.length !== count) return "uncertain";
        if (change !== "ok" && change !== "withdraw") {
          this.reconfirm = { ...created, slot };
          return this.ask(slot, target.italian, target.sameZone, true);
        }
        if (change !== "ok") {
          if (
            change === "withdraw" &&
            (await created.undo()) &&
            (await this.save({ kind: "withdrawn", slot }))
          ) {
            this.state.doubts = 2;
            delete this.state.booking;
            this.reserved = false;
            return "not_booked";
          }
          return "uncertain";
        }
        if (!(await this.save({ kind: "booked", slot }))) return "uncertain";
        this.bookedTurn = target.turn;
        this.state.booking = { start: slot.start, status: "booked" };
        return "booked";
      } finally {
        clearTimeout(filler);
        this.waitingAudio = false;
        this.busy = false;
      }
    } catch {
      return name === "confirm_time" && this.reserved ? "uncertain" : "unavailable";
    }
  }
}
