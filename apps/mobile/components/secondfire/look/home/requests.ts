import type { DashboardCardStatus } from "@secondfire/contracts";
import { readHomeRequests } from "@secondfire/core/secondfire-home";
import type { QueryFunctionContext } from "@tanstack/react-query";
import { useLocalSearchParams } from "expo-router";
import { assertSpaceScope, rpcQuery } from "../../../../lib/query/query";
import { usePhoneLook } from "../context";

export function phoneRequests() {
  return {
    ...rpcQuery("dashboard/list", { status: "pending", home: {} }),
    queryFn: (context: QueryFunctionContext) =>
      readHomeRequests(async (before) => {
        assertSpaceScope(context.queryKey);
        const page = rpcQuery(
          "dashboard/list",
          { status: "pending", home: { before } },
          undefined,
          { timeoutMs: 30_000 },
        );
        return page.queryFn(context);
      }),
  };
}

/** A link only selects a card from the authorized list. It never supplies its content. */
export function usePhoneRequest(status: DashboardCardStatus) {
  const enabled = usePhoneLook();
  const { homeCard } = useLocalSearchParams<{ homeCard?: string }>();
  const id = enabled && typeof homeCard === "string" && homeCard ? homeCard : null;
  return {
    id,
    read: id && status === "pending" ? phoneRequests() : rpcQuery("dashboard/list", { status }),
  };
}
