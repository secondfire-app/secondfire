import type { Actor } from "@rakazo/contracts";
import type { createRepos } from "@rakazo/db";
import { ComputerLimitError } from "@rakazo/db";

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
