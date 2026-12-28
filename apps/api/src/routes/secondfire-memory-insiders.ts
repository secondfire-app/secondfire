import type { MiddlewareNextFn } from "@orpc/server";
import type { Actor, appContract } from "@secondfire/contracts";
import type { PrismaClient } from "@secondfire/db";
import { requireInsider, requireSkillEditor } from "@secondfire/secondfire/data-levels";
import type { RouterContext } from "./context.js";

type Authed = RouterContext["authed"];
type Contract = typeof appContract;
type Procedures<Router, Key extends keyof Router> = {
  [Name in Key]: Router[Name] extends { handler: (...args: never[]) => infer Procedure }
    ? Procedure
    : never;
};
type GuardedRoutes = {
  [Group in "scratchpad" | "skills" | "agentSkills"]: Procedures<
    Authed[Group],
    keyof Contract[Group] & keyof Authed[Group]
  >;
};

function insiderGuard(check: (actor: Actor) => Promise<void>) {
  return async <T>({ context, next }: { context: { actor: Actor }; next: MiddlewareNextFn<T> }) => {
    await check(context.actor);
    return next();
  };
}

export function memoryInsiderOverrides(
  prisma: PrismaClient,
  { scratchpad, skills, agentSkills }: GuardedRoutes,
) {
  const editScratchpad = insiderGuard((actor) =>
    requireInsider(prisma, actor, "Only internal Space members can edit the scratchpad."),
  );
  const editSkills = insiderGuard((actor) => requireSkillEditor(prisma, actor));

  // Append middleware to completed procedures so input validation still runs first.
  return {
    scratchpad: { create: scratchpad.create.use(editScratchpad) },
    skills: {
      start: skills.start.use(editSkills),
      appendEvent: skills.appendEvent.use(editSkills),
      snapshot: skills.snapshot.use(editSkills),
      stop: skills.stop.use(editSkills),
      updateDraft: skills.updateDraft.use(editSkills),
      save: skills.save.use(editSkills),
      testRun: skills.testRun.use(editSkills),
      remove: skills.remove.use(editSkills),
    },
    agentSkills: {
      create: agentSkills.create.use(editSkills),
      update: agentSkills.update.use(editSkills),
      remove: agentSkills.remove.use(editSkills),
    },
  };
}

export function withMemoryInsiders<Routes extends GuardedRoutes>(
  prisma: PrismaClient,
  routes: Routes,
) {
  const overrides = memoryInsiderOverrides(prisma, routes);
  return {
    ...routes,
    scratchpad: { ...routes.scratchpad, ...overrides.scratchpad },
    skills: { ...routes.skills, ...overrides.skills },
    agentSkills: { ...routes.agentSkills, ...overrides.agentSkills },
  };
}
