import type { ConnectorTool } from "@secondfire/adapter-kit";
import { CATALOG_APPROVAL_TOOL } from "@secondfire/contracts";
import { expect, it } from "vitest";
import { catalogApprovalRequest } from "../../../approvals/approval-effect.js";
import type { RunContext } from "../../assembly/run-context.js";
import { loadEarlierActions } from "./secondfire-interrupted-actions.js";

const EXECUTE = "shop_execute_tool";
const route = { connectorId: "shop", toolName: EXECUTE };

/** What the catalog's own provider says of the tool behind each name. */
const catalog: Record<string, Partial<ConnectorTool>> = {
  shop_get_order: { readOnly: true },
  shop_get_refund: { readOnly: false },
};

it("asks the catalog's provider which of its tools only read, and lists the rest", async () => {
  const kinds = ["shop_get_order", "shop_get_refund", "shop_get_gone", "shop_pay"];
  const rows = kinds.map((kind) => ({
    id: kind,
    idempotencyKey: kind,
    kind,
    status: "completed",
    request: catalogApprovalRequest(EXECUTE, { tool: kind, arguments: {} }, CATALOG_APPROVAL_TOOL),
    result: {},
  }));
  const ctx = {
    runId: "run",
    run: { spaceId: "space" },
    fence: 2,
    context: {},
    state: { effects: { occurrences: [], consumedIds: new Set() } },
    secrets: [],
    tools: { connector: new Map([[EXECUTE, { name: EXECUTE, route }]]) },
    deps: {
      prisma: { externalEffect: { findMany: async () => rows, count: async () => rows.length } },
      connector: {
        resolveCall: async (call: { args: { tool: string }; route: unknown }) => {
          expect(call.route).toEqual(route);
          const tool = catalog[call.args.tool];
          if (!tool) throw new Error("The connection is gone");
          return { call, tool: { name: call.args.tool, ...tool } };
        },
      },
    },
  } as unknown as RunContext;
  const note = await loadEarlierActions(ctx, false);
  const listed = [...(note ?? "").matchAll(/"tool":"([^"]+)"/g)].map(([, tool]) => tool);
  expect(listed).toEqual(["shop_get_refund", "shop_get_gone", "shop_pay"]);
});
