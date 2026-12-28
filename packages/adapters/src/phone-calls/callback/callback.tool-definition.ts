import type { RealtimeVoiceTool } from "@secondfire/adapter-kit";
import type { Plan } from "./plan.js";

export function callbackProperties(enabled: boolean) {
  return enabled
    ? {
        callback: {
          type: "object",
          description:
            "Only for an explicitly requested callback. Use owner-supplied questions and any exact human follow-up commitment. Only use an authorized personal connected calendar and owner-approved candidate times.",
          properties: {
            fields: {
              type: "array",
              maxItems: 5,
              items: {
                type: "object",
                properties: {
                  name: { type: "string" },
                  type: { type: "string", enum: ["text", "number", "boolean"] },
                },
                required: ["name", "type"],
                additionalProperties: false,
              },
            },
            noiseReply: {
              type: "string",
              maxLength: 80,
              description:
                "Only the owner's exact standalone follow-up line for noise preventing confirmation. Otherwise omit.",
            },
            changeReply: {
              type: "string",
              maxLength: 80,
              description:
                "Only the owner's exact standalone follow-up line for changes after booking. Otherwise omit.",
            },
            humanReply: {
              type: "string",
              maxLength: 80,
              description:
                "An exact standalone line from the owner for a person request. Omit otherwise.",
            },
            schedule: {
              type: "object",
              properties: {
                calendar: {
                  type: "object",
                  properties: {
                    source: { type: "string", enum: ["connected"] },
                    accountId: { type: "string" },
                    calendarId: { type: "string" },
                  },
                  required: ["source", "accountId", "calendarId"],
                  additionalProperties: false,
                },
                minutes: { type: "integer", minimum: 5, maximum: 120 },
                timeZone: { type: "string", description: "IANA zone" },
                starts: {
                  type: "array",
                  description:
                    "One to six increasing ISO instants within 30 days, with zone offset.",
                  items: { type: "string" },
                },
              },
              required: ["calendar", "minutes", "timeZone", "starts"],
              additionalProperties: false,
            },
          },
          required: ["fields"],
          additionalProperties: false,
        },
      }
    : {};
}

export function callbackTools(plan: Plan): RealtimeVoiceTool[] {
  const tools: RealtimeVoiceTool[] = [];
  function add(name: string, description: string, properties: Record<string, unknown> = {}) {
    tools.push({
      name,
      description,
      parameters: {
        type: "object",
        properties,
        required: Object.keys(properties),
        additionalProperties: false,
      },
    });
  }
  add("stop_callbacks", "Immediately record a request never to call again.");
  if (plan.schedule || plan.fields.length || plan.humanReply)
    add("request_person", "Immediately record a request to speak to a person. No transfer.");
  if (plan.fields.length)
    add(
      "save_answer",
      "Record only a stated answer by exact field name. Use null for unstated or withdrawn answers.",
      {
        field: { type: "string" },
        value: {
          anyOf: [{ type: "string" }, { type: "number" }, { type: "boolean" }, { type: "null" }],
        },
      },
    );
  if (plan.schedule) {
    add("available_times", "Check approved times. Offer only these free options.");
    add(
      "read_back",
      "Select one free option. Use the conversation language. Set sameZone only when both parties are known to share the schedule zone.",
      {
        start: { type: "string" },
        language: { type: "string", enum: ["it", "en"] },
        sameZone: { type: "boolean" },
      },
    );
    add(
      "confirm_time",
      "Use the last question's turn. The server already has the transcript. Use accept for an unconditional yes without a time, clock or period for clear agreement referring to the matching time or part of day, change for any correction or different time, decline for refusal, unrelated for another topic, speaker_changed for a different person. Use unclear for qualification, hesitation, noise or any uncertainty.",
      {
        start: { type: "string" },
        turn: { type: "string" },
        decision: {
          type: "string",
          enum: [
            "accept",
            "clock",
            "period",
            "change",
            "decline",
            "unrelated",
            "speaker_changed",
            "unclear",
          ],
        },
      },
    );
  }
  return tools;
}
