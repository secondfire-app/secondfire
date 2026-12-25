import type {
  DirectoryCopyOptions,
  MacProfileMigrationResult,
} from "./secondfire-mac-profile-migration.js";

/** Why the previous app's profile is not here yet: that app is still open, or the copy failed. */
export type ProfileProblem = "running" | "failed";
export type ProfileAnswer = "retry" | "continue" | "quit";

export function profileProblem(result: MacProfileMigrationResult): ProfileProblem | undefined {
  const copies = [result.userData, result.pageAppsData];
  if (copies.includes("deferred-running")) return "running";
  if (copies.includes("failed")) return "failed";
}

/**
 * Asks until the profile is copied, or the person goes on without it or quits. The previous
 * profile stays where it was in every case. False means quit.
 */
export async function settleProfileProblem(
  first: ProfileProblem | undefined,
  actions: {
    ask: (problem: ProfileProblem, canContinue: boolean) => Promise<ProfileAnswer>;
    migrate: (options: DirectoryCopyOptions) => MacProfileMigrationResult;
    /** The person starts afresh, so a later launch must not replace what they set up. */
    startAfresh: () => void;
  },
): Promise<boolean> {
  let problem = first;
  let asked = false;
  while (problem) {
    const answer = await actions.ask(problem, asked || problem === "failed");
    if (answer === "quit") return false;
    if (answer === "continue" && problem === "failed") {
      actions.startAfresh();
      return true;
    }
    asked = true;
    problem = profileProblem(actions.migrate({ ignoreRunningLock: answer === "continue" }));
  }
  return true;
}
