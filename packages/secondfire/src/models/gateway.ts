import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import * as z from "zod";
import type { gatewayModels } from "./config.js";
import { loopbackEndpoint } from "./config.js";

type Receipt = {
  model: string | null;
  provider?: string;
  method?: string;
  status: number;
};

export function createSecondfireGateway(options: {
  token: string;
  models: NonNullable<ReturnType<typeof gatewayModels>>;
  allowedProviders: ReadonlySet<string> | null;
  record: (receipt: Receipt) => void;
  transport?: typeof fetch;
}) {
  if (!options.token.trim()) throw new Error("Koala Gateway requires a bearer token");
  const bearer = Buffer.from(`Bearer ${options.token}`);
  const app = new Hono();
  app.post(
    "/v1/chat/completions",
    bodyLimit({
      maxSize: 24 * 1024 * 1024,
      onError: (c) => {
        options.record({ model: null, status: 413 });
        return c.json({ error: "Richiesta al Gateway troppo grande." }, 413);
      },
    }),
    async (c) => {
      const authorization = Buffer.from(c.req.header("authorization") ?? "");
      if (authorization.length !== bearer.length || !timingSafeEqual(authorization, bearer)) {
        options.record({ model: null, status: 401 });
        return c.json({ error: "Accesso al Gateway negato." }, 401);
      }
      const input = z
        .looseObject({ model: z.string().min(1) })
        .safeParse(await c.req.json().catch(() => undefined));
      if (!input.success) {
        options.record({ model: null, status: 400 });
        return c.json({ error: "Richiesta al Gateway non valida." }, 400);
      }
      const { model } = input.data;
      const route = Object.hasOwn(options.models, model) ? options.models[model] : undefined;
      if (!route || (options.allowedProviders && !options.allowedProviders.has(route.provider))) {
        options.record({ model: route ? model : null, status: 403 });
        return c.json({ error: "Destinazione non ammessa." }, 403);
      }
      const endpoint = loopbackEndpoint(route.upstream, "/v1");
      const upstream = await (options.transport ?? fetch)(`${endpoint}/chat/completions`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...(route.token && { authorization: `Bearer ${route.token}` }),
        },
        body: JSON.stringify({ ...input.data, model: route.upstreamModel }),
        signal: AbortSignal.any([c.req.raw.signal, AbortSignal.timeout(120_000)]),
        redirect: "error",
      }).catch(() => undefined);
      const status = upstream?.status ?? 502;
      options.record({ model, provider: route.provider, method: route.method, status });
      if (!upstream?.ok) {
        await upstream?.body?.cancel();
        return Response.json(
          { error: "Il modello non ha risposto." },
          { status: status >= 400 ? status : 502 },
        );
      }
      return new Response(upstream.body, {
        status,
        headers: { "content-type": upstream.headers.get("content-type") ?? "application/json" },
      });
    },
  );
  return app;
}
