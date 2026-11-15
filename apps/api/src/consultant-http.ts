import type { Auth } from "@rakazo/auth";
import { consultantPasswordHash } from "@rakazo/auth";
import { ConsultantRegistrationSchema } from "@rakazo/contracts";
import { isMessagingEmail } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import { ConsultantError, createConsultantService, isConsultantAccount } from "@rakazo/db";
import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { consultantHttpAllowed } from "./consultant-access.js";
import { requestBodyLimit } from "./request-body-limit.js";
import { throttleKey, windowCounter } from "./window-counter.js";

/** Every HTTP session is checked before routing; RPC has its path-aware base middleware. */
export function mountConsultantBoundary(
  app: Hono,
  prisma: PrismaClient,
  auth: Auth,
  clientIp: (c: Context) => string | undefined,
) {
  const attempts = windowCounter(60_000);
  app.use("*", async (c, next) => {
    const path = c.req.path;
    if (
      [
        "/api/consultant/register",
        "/rpc/consultant/previewInvite",
        "/rpc/consultant/acceptInvite",
      ].includes(path) &&
      attempts(throttleKey(clientIp(c))) > 30
    )
      return c.json({ error: "Troppi tentativi. Riprova fra un minuto." }, 429, {
        "retry-after": "60",
      });
    if (!path.startsWith("/rpc/")) {
      const session = await auth.api.getSession({ headers: c.req.raw.headers });
      if (
        session &&
        (await isConsultantAccount(prisma, session.user.id)) &&
        !consultantHttpAllowed(c.req.method, path)
      )
        return c.json({ error: "Non permesso" }, 403, { "cache-control": "no-store" });
    }
    return next();
  });
}
export function mountConsultantRegistration(
  app: Hono,
  deps: {
    prisma: PrismaClient;
    auth: Auth;
    webOrigin: string;
    passwordAuth: boolean;
    checkBreaches: boolean;
  },
) {
  const service = createConsultantService(deps.prisma);
  app.post("/api/consultant/register", bodyLimit({ maxSize: 8192 }), async (c) => {
    c.header("cache-control", "no-store");
    if (c.req.header("origin") !== deps.webOrigin || !deps.passwordAuth)
      return c.json({ error: "Non permesso" }, 403);
    const parsed = ConsultantRegistrationSchema.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success || isMessagingEmail(parsed.data.email))
      return c.json({ error: "Controlla nome, email e password (da 8 a 128 caratteri)." }, 400);
    try {
      // Reject invalid invitations before spending CPU on password hashing.
      await service.previewInvite(parsed.data.token);
      const passwordHash = await consultantPasswordHash(
        deps.auth,
        parsed.data.password,
        deps.checkBreaches,
      );
      await service.register({ ...parsed.data, passwordHash });
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof ConsultantError)
        return c.json(
          { error: error.message },
          error.code === "NOT_FOUND"
            ? 404
            : error.code === "FORBIDDEN"
              ? 403
              : error.code === "CONFLICT"
                ? 409
                : 400,
        );
      // Concurrent registrations of one address must not leak a database failure.
      if (error && typeof error === "object" && "code" in error && error.code === "P2002")
        return c.json({ error: "Questo indirizzo ha già un conto Koala completo" }, 409);
      throw error;
    }
  });
}

/** Export tokens authenticate a user without a session cookie; apply the same account boundary. */
export async function consultantExportUser(prisma: PrismaClient, userId: string | null) {
  if (userId && (await isConsultantAccount(prisma, userId)))
    throw new HTTPException(403, { message: "Non permesso" });
  return userId;
}

const previewBodyLimit = requestBodyLimit(2048);
/** Upstream discards anonymous RPC bodies: preserve only the bounded invite preview payload. */
export async function consultantRequestBody(
  c: Context,
  signedIn: boolean,
  ordinaryLimit: (c: Context, signedIn: boolean) => Promise<Response | undefined>,
) {
  if (!signedIn && c.req.path === "/rpc/consultant/previewInvite")
    return (await previewBodyLimit(c, async () => undefined)) || undefined;
  return ordinaryLimit(c, signedIn);
}
