import type { Actor } from "@secondfire/contracts";
import type { createRepos } from "@secondfire/db";
import { ComputerLimitError } from "@secondfire/db";

type CreateBot = ReturnType<typeof createRepos>["createBot"];

export async function createAccountImportedBot(
  repos: Pick<ReturnType<typeof createRepos>, "createBot">,
  actor: Actor,
  input: Parameters<CreateBot>[1],
) {
  try {
    return await repos.createBot(actor, input);
  } catch (error) {
    if (!(error instanceof ComputerLimitError)) throw error;
    return repos.createBot(actor, { ...input, computerMode: "team" });
  }
}
