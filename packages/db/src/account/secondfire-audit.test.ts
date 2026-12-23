import { expect, it } from "vitest";
import { listAuditEvents } from "./audit-events.js";

it("finds the entire action history under either spelling and presents a single name", async () => {
  const actions = ["koala.model_call", "secondfire.model_call"];
  const db = {
    auditEvent: {
      findMany: async ({ where }: { where: { action: { in: string[] } } }) =>
        actions
          .filter((action) => where.action.in.includes(action))
          .map((action, i) => ({
            action,
            id: String(i),
            actorType: "user",
            outcome: "success",
            createdAt: new Date(0),
            metadata: {},
          })),
    },
  };
  for (const action of actions) {
    const page = await listAuditEvents(db as never, "org", { action, limit: 10 });
    expect(page.events.map((row) => row.action)).toEqual([
      "secondfire.model_call",
      "secondfire.model_call",
    ]);
  }
});
