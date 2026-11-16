import { withKoalaFullAccessFixture } from "@rakazo/db/koala-access-test-support";
import { getAwaySummary as summary } from "./away-summary.js";

export { buildAwaySummaryRow } from "./away-summary.js";

/** Original summary tests use an explicit full-access viewer. */
export const getAwaySummary: typeof summary = (db, ...args) =>
  summary(withKoalaFullAccessFixture(db), ...args);
