import { StreamableHTTPError } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { isRecord, MCP_SOURCE_PRESETS, mcpApprovalProvider } from "@secondfire/core";
import type { PrismaClient } from "@secondfire/db";
import { messagesFor } from "./secondfire-gmail.js";
import { expectedFailure, McpConnectFailure } from "./sessions/mcp-connection-errors.js";

const GOOGLE_MCP_SERVICE_APIS: Record<string, string> = {
  "gmailmcp.googleapis.com": "gmail.googleapis.com",
  "calendarmcp.googleapis.com": "calendar-json.googleapis.com",
  "drivemcp.googleapis.com": "drive.googleapis.com",
  "docsmcp.googleapis.com": "docs.googleapis.com",
  "sheetsmcp.googleapis.com": "sheets.googleapis.com",
  "slidesmcp.googleapis.com": "slides.googleapis.com",
  "tasksmcp.googleapis.com": "tasks.googleapis.com",
  "chatmcp.googleapis.com": "chat.googleapis.com",
};

export function googleApiEnableMessage(
  endpoint: string | null | undefined,
  localized?: string,
): string {
  const host = endpoint && URL.canParse(endpoint) ? new URL(endpoint).hostname : undefined;
  const library = (api: string) => `https://console.cloud.google.com/apis/library/${api}`;
  if (!host) {
    return "HTTP 403: Google rejected access to this MCP server. Enable its APIs in Google Cloud Console: https://console.cloud.google.com/apis/library";
  }
  const serviceApi = GOOGLE_MCP_SERVICE_APIS[host];
  if (localized) {
    const links = serviceApi ? [library(serviceApi), library(host)] : [library(host)];
    return [localized, ...links].join(" ");
  }
  if (serviceApi) {
    return `HTTP 403: Google rejected access to this MCP server. Enable both APIs in your Google Cloud project: ${library(serviceApi)} and ${library(host)}`;
  }
  return `HTTP 403: Google rejected access to this MCP server. Enable the API in your Google Cloud project: ${library(host)}`;
}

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
      const localized = `${status}: ${hint.translation.replaceAll("{product}", product)}`;
      return new McpConnectFailure(
        hint === copy.eaQl_K ? localized : googleApiEnableMessage(origin, localized),
        expectedFailure(error),
      );
    }
  }
  if (isRecord(body?.result) && Array.isArray(body.result.tools))
    return new McpConnectFailure(status, expectedFailure(error));
  return error;
}
