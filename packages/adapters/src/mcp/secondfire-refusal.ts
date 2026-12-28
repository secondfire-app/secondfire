import { StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { isRecord, MCP_SOURCE_PRESETS, mcpApprovalProvider } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { messagesFor } from "./secondfire-gmail.js";
import { expectedFailure, McpConnectFailure } from "./sessions/mcp-connection-errors.js";

function responseBody(message: string) {
  const start = message.indexOf("{");
  if (start < 0) return;
  try {
    const body: unknown = JSON.parse(message.slice(start));
    if (isRecord(body)) return body;
  } catch {
    // The SDK also embeds plain text and HTML in HTTP errors.
  }
}

export async function safeMcpRefusal(
  error: unknown,
  endpoint: string | null,
  prisma: PrismaClient,
  userId: string,
) {
  if (
    !(error instanceof StreamableHTTPError) ||
    !error.code ||
    error.code < 400 ||
    error.code >= 600
  )
    return error;
  const body = responseBody(error.message);
  const status = `HTTP ${error.code}`;
  const origin = error.code === 403 && endpoint ? URL.parse(endpoint)?.origin : undefined;
  if (origin?.endsWith("mcp.googleapis.com") && mcpApprovalProvider(origin) === "Google") {
    const product = MCP_SOURCE_PRESETS.find(
      ({ url }) => url && new URL(url).origin === origin,
    )?.name;
    if (product) {
      // Only classify the error, never instructions or text in a public tool list.
      const detail = body && !body.error ? "" : error.message;
      const copy = await messagesFor({ prisma, userId }).catch(() => messagesFor());
      const hint =
        /\b(?:ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficient_scope|insufficient (?:authentication )?scopes?|upscoping)\b/i.test(
          detail,
        )
          ? copy.eaQl_K
          : /\bSERVICE_DISABLED\b/.test(detail)
            ? copy["3H3AOM"]
            : copy.gGW1Tr;
      return new McpConnectFailure(
        `${status}: ${hint.translation.replaceAll("{product}", product)}`,
        expectedFailure(error),
      );
    }
  }
  if (isRecord(body?.result) && Array.isArray(body.result.tools))
    return new McpConnectFailure(status, expectedFailure(error));
  return error;
}
