import { createRunExecutor as createExecutor } from "../executor.js";
import { withEmptyChatModelPreferences } from "./koala-chat-model.js";

/** Run the real executor with the additive table present in legacy in-memory fixtures. */
export function createRunExecutor(...args: Parameters<typeof createExecutor>) {
  withEmptyChatModelPreferences(args[0].prisma);
  return createExecutor(...args);
}
