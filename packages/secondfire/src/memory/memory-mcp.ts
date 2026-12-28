import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { AdapterContext } from "@secondfire/adapter-kit";
import type { PrismaClient } from "@secondfire/db";
import { runAsTenant } from "@secondfire/db";
import * as z from "zod";
import type { PilotActor } from "../data-levels.js";
import type { OrganizationMemoryResolver } from "./arkbrain-secondfire-memory.js";
import { searchMemory } from "./search-service.js";

const source = z.object({
  id: z.string(),
  kind: z.enum(["chat", "practice", "sheet", "note"]),
  title: z.string(),
  body: z.string(),
  canWrite: z.boolean().optional(),
});
const output = z.object({ sources: z.array(source).max(5) });

export async function askMemory(
  prisma: PrismaClient,
  actor: PilotActor,
  query: string,
  remote?: { context: AdapterContext; resolve?: OrganizationMemoryResolver },
) {
  const server = new McpServer({ name: "koala-memory", title: "Secondfire Memory", version: "1" });
  server.registerTool(
    "search_memory",
    {
      inputSchema: { query: z.string().min(1).max(500) },
      outputSchema: output.shape,
    },
    async ({ query }) => {
      const sources = await runAsTenant(actor, () =>
        searchMemory(
          prisma,
          actor,
          query,
          undefined,
          remote?.resolve ? { context: remote.context, resolve: remote.resolve } : undefined,
        ),
      );
      return { content: [], structuredContent: { sources } };
    },
  );
  // The trusted application binds identity before creating the transport. No listener or token
  // exists that an external assistant can use to select a space or borrow a session.
  const [caller, service] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "koala", version: "1" });
  try {
    await server.connect(service);
    await client.connect(caller);
    const result = await client.callTool({ name: "search_memory", arguments: { query } });
    if (result.isError) throw new Error("Secondfire memory search failed");
    return output.parse(result.structuredContent).sources;
  } finally {
    await Promise.all([client.close(), server.close()]);
  }
}
