import { readFileSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";

export function pilotGuideMiddleware() {
  const page = readFileSync(new URL("./guida.html", import.meta.url), "utf8");
  return (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (
      req.url?.split("?", 1)[0] !== "/ext/koala-guida/" ||
      (req.method !== "GET" && req.method !== "HEAD")
    )
      return next();
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.setHeader(
      "content-security-policy",
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'self'; base-uri 'none'",
    );
    res.end(req.method === "HEAD" ? undefined : page);
  };
}
