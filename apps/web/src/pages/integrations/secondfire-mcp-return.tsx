import { Trans } from "@lingui/react/macro";
import {
  DESKTOP_MCP_OAUTH_STATE_PREFIX,
  MOBILE_MCP_OAUTH_STATE_PREFIX,
  secondfireMobileReturns,
} from "@secondfire/contracts";
import { LEGACY_DESKTOP_SCHEME } from "@secondfire/core/desktop-scheme";
import { Button } from "@secondfire/ui-web";

export function mobileMcpReturn(params: URLSearchParams) {
  return import.meta.env.SECONDFIRE_PILOT &&
    params.get("state")?.startsWith(MOBILE_MCP_OAUTH_STATE_PREFIX)
    ? `${secondfireMobileReturns.mcp}?${params}`
    : null;
}

export function desktopMcpReturn(params: URLSearchParams) {
  if (!import.meta.env.SECONDFIRE_PILOT) return null;
  if (!params.get("state")?.startsWith(DESKTOP_MCP_OAUTH_STATE_PREFIX)) return null;
  // compat-shim(after v0.40.0): keep returning to koala-team:// so 0.40.0 and newer desktop
  // installs (which register both secondfire:// and koala-team://) both complete MCP OAuth.
  return `${LEGACY_DESKTOP_SCHEME}://mcp-oauth?${params}`;
}

export function OpenDesktopApp({ url }: { url: string }) {
  return (
    <Button type="button" className="mt-5" onClick={() => window.location.replace(url)}>
      <Trans>Open Rakazo</Trans>
    </Button>
  );
}
