import { defineMiddleware } from "astro:middleware";
import { secondfirePublishedCopy } from "@secondfire/core/published-copy";
import { showUpstreamProject } from "./secondfire-publisher";

// Apply the same naming to all rendered locales, the Markdown twins and the agent indexes.
export const onRequest = defineMiddleware(async (_, next) => {
  const response = await next();
  if (showUpstreamProject) return response;
  if (!response.body || !response.headers.get("content-type")?.startsWith("text/")) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(secondfirePublishedCopy(await response.text()), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
