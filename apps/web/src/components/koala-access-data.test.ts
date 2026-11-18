import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { spaceQueries } from "../lib/query/query";
import { refreshKoalaAccessOnFrame } from "./koala-access-data";
import { koalaOwnerAgent, koalaOwnerCompany } from "./koala-access-test-support";

it("refreshes access on roster and reconnect frames without crossing the signed-in user's cache", async () => {
  const client = new QueryClient();
  const company = spaceQueries("person-a", "space").koalaAccess.company.queryKey();
  const agent = spaceQueries("person-a", "space").koalaAccess.agent.queryKey({
    input: { botId: "legal" },
  });
  const other = spaceQueries("person-b", "space").koalaAccess.company.queryKey();
  client.setQueryData(company, koalaOwnerCompany);
  client.setQueryData(other, koalaOwnerCompany);
  client.setQueryData(agent, koalaOwnerAgent);
  await refreshKoalaAccessOnFrame(client, "person-a", { type: "roster" });
  expect(client.getQueryState(company)?.isInvalidated).toBe(true);
  expect(client.getQueryState(agent)?.isInvalidated).toBe(true);
  expect(client.getQueryState(other)?.isInvalidated).toBe(false);
  client.clear();
});
