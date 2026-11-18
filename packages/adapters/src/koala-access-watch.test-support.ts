import { withKoalaFullAccessFixture } from "@rakazo/db/koala-access-test-support";
import * as watch from "./routines/routine-watch.js";

export * from "./routines/routine-watch.js";
/** Permission-independent watch unit fixtures have an explicit full-access owner. */
export const checkRoutineWatch: typeof watch.checkRoutineWatch = (deps, ...args) =>
  watch.checkRoutineWatch(
    { ...deps, prisma: withKoalaFullAccessFixture(deps.prisma ?? {}) },
    ...args,
  );
export const tickRoutineWatch: typeof watch.tickRoutineWatch = (deps, ...args) =>
  watch.tickRoutineWatch(
    { ...deps, prisma: withKoalaFullAccessFixture(deps.prisma ?? {}) },
    ...args,
  );
