import { withKoalaFullAccessFixture } from "@rakazo/db/koala-access-test-support";
import { withKoalaFileFixture } from "./koala-use.test-support.js";
import { createRunExecutor as createExecutor } from "./runs/executor/executor.js";

/** Existing non-permission unit suites explicitly run as an owner with full access.
 * PostgreSQL suites use the real executor and permission tables instead of this fixture.
 */
export const createRunExecutor: typeof createExecutor = (deps) =>
  createExecutor({
    ...deps,
    prisma: withKoalaFullAccessFixture(deps.prisma),
    sandbox: withKoalaFileFixture(deps.sandbox),
  });
