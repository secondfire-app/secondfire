import { withKoalaFullAccessFixture } from "@rakazo/db/koala-access-test-support";
import { querySpaceSearch as search } from "./content/search.js";

/** Original search ranking fixtures explicitly grant full access. */
export const querySpaceSearch: typeof search = (db, ...args) =>
  search(withKoalaFullAccessFixture(db), ...args);
