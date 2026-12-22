import { Trans } from "@lingui/react/macro";
import { DESKTOP_MCP_OAUTH_STATE_PREFIX } from "@rakazo/contracts";
import { DESKTOP_SCHEME } from "@rakazo/core/desktop-scheme";
import { Button } from "@rakazo/ui-web";

export function desktopMcpReturn(params: URLSearchParams) {
  if (!import.meta.env.SECONDFIRE_PILOT) return null;
  if (!params.get("state")?.startsWith(DESKTOP_MCP_OAUTH_STATE_PREFIX)) return null;
  return `${DESKTOP_SCHEME}://mcp-oauth?${params}`;
}

export function OpenDesktopApp({ url }: { url: string }) {
  return (
    <Button type="button" className="mt-5" onClick={() => window.location.replace(url)}>
      <Trans>Open Rakazo</Trans>
    </Button>
  );
}
