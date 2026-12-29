// Recover the final local changes to the retired clients without building them.
import { execFileSync } from "node:child_process";
import { normalizedTree } from "./normalize.mjs";

const base = normalizedTree("13f1b53a8489243accc96b2ad638c20457b0b483");
const last = "14d533b05a71543810459d86d2468f956d59170f";
execFileSync(
  "git",
  ["diff", base, last, "--", "apps/blood-bot", "apps/exact", "packages/testkit/src/blood-bot"],
  { stdio: "inherit" },
);
