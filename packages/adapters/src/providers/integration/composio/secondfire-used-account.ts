import { isRecord } from "@secondfire/core";
import { COMPOSIO_MULTI_EXECUTE_TOOL } from "./composio-batch.js";
import { composioSlugKey } from "./composio-connection-state.js";

type Call = { tool: string; args?: Record<string, unknown>; account?: string };

/** The actions one session call runs: a group reaches the provider in a single call. */
function actionsIn({ tool, args, account }: Call): Call[] {
  if (tool !== COMPOSIO_MULTI_EXECUTE_TOOL) return [{ tool, account }];
  return [args?.tools].flat().map((item) => {
    const { tool_slug, account: chosen } = isRecord(item) ? item : {};
    return { tool: String(tool_slug), account: chosen == null ? undefined : String(chosen) };
  });
}

/**
 * The account a call of the shared session uses: the one it names, or the only one the session
 * holds for its app. A longer app name owns its actions (GITHUB_MCP, not GITHUB). Undefined also
 * for a group whose actions use different ones.
 */
export function usedAccount(
  held: Readonly<Record<string, string[]>>,
  call: Call,
): string | undefined {
  const accounts = new Set(
    actionsIn(call).map(({ tool, account }) => {
      if (account) return account;
      const action = composioSlugKey(tool);
      const [app] = Object.keys(held)
        .filter((name) => action.startsWith(`${composioSlugKey(name)}_`))
        .sort((one, other) => other.length - one.length);
      return app && held[app]!.length === 1 ? held[app]![0] : undefined;
    }),
  );
  return accounts.size === 1 ? [...accounts][0] : undefined;
}
