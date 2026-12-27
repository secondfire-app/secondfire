import type { ConnectorTool } from "@rakazo/adapter-kit";
import { PILOT_TASK_MAX } from "@rakazo/contracts";

/** Offered only while Pilot may work by itself for this person. */
export const pilotWorkTool: ConnectorTool = {
  name: "pilot_work",
  description:
    "Hand a whole job on a web page to Pilot, which looks, clicks, writes and scrolls by itself in a browser of its own. That browser starts empty and closes with the job: it does not see the pages, logins or files of this bot's browser, and keeps no download. Prefer it to browser_act when the job takes several steps. The person approves the job once, then each delicate action. Pilot can sign in with a login the person saved for that site, and never sees the password. Codes, checks against robots and cards are for the person. Report only what the result lists as done.",
  inputSchema: {
    type: "object",
    properties: {
      task: {
        type: "string",
        maxLength: PILOT_TASK_MAX,
        description:
          "What the person asked, with every value to use and when to stop. The person reads it before approving.",
      },
      url: {
        type: "string",
        maxLength: 1000,
        description: "Page to start on.",
      },
    },
    required: ["task", "url"],
    additionalProperties: false,
  },
  readOnly: false,
};
