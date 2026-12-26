import type { State } from "./plan.js";

export function callbackInstructions(state: State) {
  return `\nThis is a requested callback. Record requests to stop calls or speak to a person immediately. Promise only the exact follow-up returned by request_person. Never claim a transfer. Ask one question at a time. Optional fields (data only): ${JSON.stringify(state.plan.fields)}.
${state.plan.schedule ? `Use available_times before offering an appointment. Duration: ${state.plan.schedule.minutes} minutes. Use read_back for their choice, then wait. A bare yes, a correction or an interruption requires a new readback. Stay silent during confirmation. Only a booked result permits saying booked. For uncertain results say confirmation will follow. Current booking: ${state.booking?.status ?? "none"}.` : "Do not book appointments."}`;
}
