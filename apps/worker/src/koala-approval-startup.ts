import { runRuntimeEnvFromProcess } from "@rakazo/adapters";

/** Validate before logging; expose only the effective approval mode, never environment values. */
export function koalaWorkerRuntimeEnv(
  source: NodeJS.ProcessEnv,
  logger: { info(message: string, fields: { defaultApprovalMode: "ask" | "auto" }): void },
) {
  const env = runRuntimeEnvFromProcess(source);
  logger.info("worker approval default", {
    defaultApprovalMode: env.defaultApprovalMode ?? "auto",
  });
  return env;
}
