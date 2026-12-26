import type { RealtimeVoiceTool } from "@rakazo/adapter-kit";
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
      "Select one free option. First ask for an explicit yes repeating the local time after the readback. Then call this tool and speak only its exact label, including date, time, zone and offset.",
      { start: { type: "string" } },
    );
    add(
      "confirm_time",
      "Only for an unambiguous affirmative repeating the time immediately after the full readback. Never for a correction. Quote the complete answer exactly.",
      { start: { type: "string" }, quote: { type: "string" }, affirmative: { type: "boolean" } },
    );
  }
  return tools;
}
