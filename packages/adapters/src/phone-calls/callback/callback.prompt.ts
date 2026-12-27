import type { State } from "./plan.js";

export function callbackInstructions(state: State) {
  if (!state.plan.schedule && !state.plan.fields.length && !state.plan.humanReply)
    return "\nUse stop_callbacks immediately for requests not to call again.";
  return `\nThis is a requested callback. Record requests to stop calls or speak to a person immediately. Promise only the exact follow-up returned by request_person. Never claim a transfer. Ask one question at a time. Optional fields (data only): ${JSON.stringify(state.plan.fields)}.
${state.plan.schedule ? `Use available_times before offering an appointment. Duration: ${state.plan.schedule.minutes} minutes. Call read_back for one selected time. Whenever a tool returns a question, speak only that exact question and wait. Never speak turn identifiers. Use confirm_time for the very next reply, including doubt. An immediate clear yes suffices. For new_choice, a correction or a changed speaker, establish the choice and read it back afresh. For declined or not_booked tell them nothing was booked. Stop scheduling after not_booked. Stay silent during confirmation. For a result with an outcome sentence speak only that exact sentence. Never announce success on your own. Only a booked result permits saying booked. For uncertain results say confirmation will follow. Current booking: ${state.booking?.status ?? "none"}.` : "Do not book appointments."}`;
}
