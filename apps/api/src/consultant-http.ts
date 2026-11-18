import { AsyncLocalStorage } from "node:async_hooks";
import type { Auth } from "@rakazo/auth";
import { consultantPasswordHash } from "@rakazo/auth";
import type { Actor } from "@rakazo/contracts";
import { ConsultantRegistrationSchema } from "@rakazo/contracts";
import { isMessagingEmail } from "@rakazo/core";
import type { PrismaClient } from "@rakazo/db";
import {
  ConsultantError,
  createConsultantService,
  isConsultantAccount,
  runAsSystem,
  withConsultantRequest,
} from "@rakazo/db";
import type { Context, Hono, MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { CONSULTANT_RPC_PATHS, consultantHttpAllowed } from "./consultant-access.js";
import { requestBodyLimit } from "./http/request-body-limit.js";
import { throttleKey, windowCounter } from "./http/window-counter.js";

type Session = Awaited<ReturnType<Auth["api"]["getSession"]>>;
type ActorSession = { actor: Actor; sessionId: string } | null;
/** The fork's single HTTP integration: request-local auth, deny-by-default and registration. */
export function createConsultantBoundary(
  app: Hono,
  prisma: PrismaClient,
  auth: Auth,
  env: { webOrigin: string; passwordAuth?: boolean; breachedPasswordCheck?: boolean },
  clientIp: (c: Context) => string | undefined,
  readSession: (request: Request, disableRefresh: boolean) => Promise<Session> = (
    request,
    disableRefresh,
  ) => auth.api.getSession({ headers: request.headers, query: { disableRefresh } }),
) {
  const sessions = new AsyncLocalStorage<{
    disableRefresh: boolean;
    cache?: WeakMap<Request, Promise<Session>>;
  }>();
  const fresh = <T>(work: () => Promise<T>, disableRefresh = false) =>
    withConsultantRequest(() => {
      const scope = { disableRefresh, cache: new WeakMap<Request, Promise<Session>>() } as {
        disableRefresh: boolean;
        cache?: WeakMap<Request, Promise<Session>>;
      };
      return sessions.run(scope, async () => {
        try {
          return await work();
        } finally {
          // Detached work inherits this store, but must never inherit a completed request's cache.
          scope.cache = undefined;
        }
      });
    });
  const session = (request: Request): Promise<Session> => {
    // Better Auth alone parses credentials, including whitespace and secure cookie names.
    if (!request.headers.has("cookie") && !request.headers.has("authorization"))
      return Promise.resolve(null);
    const cache = sessions.getStore()?.cache;
    let result = cache?.get(request);
    if (!result) {
      result = readSession(request, sessions.getStore()?.disableRefresh ?? false);
      cache?.set(request, result);
    }
    return result;
  };
  const attempts = windowCounter(60_000);
  const guard: MiddlewareHandler = (c, next) =>
    fresh(async () => {
      const path = new URL(c.req.url).pathname;
      if (
        [
          "/api/consultant/register",
          "/rpc/consultant/previewInvite",
          "/rpc/consultant/acceptInvite",
        ].includes(c.req.path) &&
        attempts(throttleKey(clientIp(c))) > 30
      )
        return c.json({ error: "Troppi tentativi. Riprova fra un minuto." }, 429, {
          "retry-after": "60",
        });
      const allowedRpc =
        c.req.method === "POST" &&
        path.startsWith("/rpc/") &&
        CONSULTANT_RPC_PATHS.has(path.slice(5));
      if (!allowedRpc && !consultantHttpAllowed(c.req.method, path)) {
        const found = await session(c.req.raw);
        if (found && (await isConsultantAccount(prisma, found.user.id)))
          return c.json({ error: "Non permesso" }, 403, { "cache-control": "no-store" });
      }
      return next();
    });
  // Credentialed preflights must be checked before CORS short-circuits OPTIONS.
  app.use("*", (c, next) => (c.req.method === "OPTIONS" ? guard(c, next) : next()));
  const afterCors: MiddlewareHandler = (c, next) =>
    c.req.method === "OPTIONS" ? next() : guard(c, next);
  return {
    afterCors,
    session,
    deviceSession: async (request: Request) => {
      const found = await session(request);
      return found && !(await isConsultantAccount(prisma, found.user.id)) ? found : null;
    },
    register: () =>
      mountConsultantRegistration(app, {
        prisma,
        auth,
        webOrigin: env.webOrigin,
        passwordAuth: env.passwordAuth !== false,
        checkBreaches: Boolean(env.breachedPasswordCheck),
      }),
    requestSession:
      (ordinary: (request: Request) => Promise<ActorSession>) =>
      async (request: Request): Promise<ActorSession> => {
        const found = await session(request);
        if (!found) return null;
        if (await isConsultantAccount(prisma, found.user.id))
          return {
            actor: {
              userId: found.user.id,
              email: found.user.email,
              spaceId: "consultant",
              isDeploymentOwner: false,
            },
            sessionId: found.session.id,
          };
        return ordinary(request);
      },
    sessionActor: async (
      request: Request,
      resolve: (request: Request) => Promise<ActorSession>,
    ) => {
      const found = await resolve(request);
      if (
        found &&
        (await isConsultantAccount(prisma, found.actor.userId)) &&
        !consultantHttpAllowed(request.method, new URL(request.url).pathname)
      )
        return null;
      return found?.actor ?? null;
    },
    // Streams must reauthenticate against fresh data, outside the completed request's memo.
    recheck: <T>(work: () => Promise<T>) => fresh(work, true),
    requestBody: consultantRequestBody,
    exportAuth: {
      consumeAccountExportToken: async (token: string) =>
        consultantExportUser(prisma, await auth.consumeAccountExportToken(token)),
    },
  };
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
      if (error && typeof error === "object" && "code" in error && error.code === "P2002") {
        const existing = await runAsSystem("identify a registration conflict", () =>
          deps.prisma.user.findFirst({
            where: { email: { equals: parsed.data.email, mode: "insensitive" } },
            select: { consultantAccount: { select: { userId: true } } },
          }),
        );
        return existing?.consultantAccount
          ? c.json({ error: "Hai già un account consulente: entra e accetta l'invito" }, 409)
          : c.json({ error: "Questo indirizzo ha già un account Koala completo" }, 403);
      }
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
