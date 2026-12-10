import type { MiddlewareNextFn } from "@orpc/server";
import type { Actor } from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";
import { requireInsider } from "@rakazo/koala-pilot/data-levels";
import type { RouterContext } from "./context.js";

type Authed = RouterContext["authed"];
type Procedures<Router, Key extends keyof Router> = {
  [Name in Key]: Router[Name] extends { handler: (...args: never[]) => infer Procedure }
    ? Procedure
    : never;
};

function insiderGuard(prisma: PrismaClient, message: string) {
  return async <T>({ context, next }: { context: { actor: Actor }; next: MiddlewareNextFn<T> }) => {
    await requireInsider(prisma, context.actor, message);
    return next();
  };
}

export function withMemoryInsiders<
  Routes extends {
    scratchpad: Procedures<Authed["scratchpad"], "create">;
    skills: Procedures<
      Authed["skills"],
      "start" | "appendEvent" | "snapshot" | "stop" | "updateDraft" | "save" | "testRun" | "remove"
    >;
  },
>(prisma: PrismaClient, routes: Routes) {
  const { scratchpad, skills } = routes;
  const editScratchpad = insiderGuard(
    prisma,
    "Only internal Space members can edit the scratchpad.",
  );
  const editSkills = insiderGuard(prisma, "Only internal Space members can edit skills.");

  // Append middleware to completed procedures so input validation still runs first.
  return {
    ...routes,
    scratchpad: { ...scratchpad, create: scratchpad.create.use(editScratchpad) },
    skills: {
      ...skills,
      start: skills.start.use(editSkills),
      appendEvent: skills.appendEvent.use(editSkills),
      snapshot: skills.snapshot.use(editSkills),
      stop: skills.stop.use(editSkills),
      updateDraft: skills.updateDraft.use(editSkills),
      save: skills.save.use(editSkills),
      testRun: skills.testRun.use(editSkills),
      remove: skills.remove.use(editSkills),
    },
  };
}
