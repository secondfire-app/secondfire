import { defineMiddleware } from "astro:middleware";
import { koalaPublishedCopy } from "../../../packages/core/src/primitives/koala-published-copy.js";

// Apply the same naming to all rendered locales, the Markdown twins and the agent indexes.
export const onRequest = defineMiddleware(async (_, next) => {
  const response = await next();
  if (!response.body || !response.headers.get("content-type")?.startsWith("text/")) return response;
  const headers = new Headers(response.headers);
  headers.delete("content-length");
  return new Response(koalaPublishedCopy(await response.text()), {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
});
