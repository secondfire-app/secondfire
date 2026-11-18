import {
  isCloudMetadataAddress,
  isCloudMetadataHost,
  isLinkLocalAddress,
  normalizeHost,
} from "@rakazo/contracts";
import { sensitiveQueryParameter } from "./integrations/connector-http.js";
import { validateUrl } from "./mcp/mcp-transport.js";

/** Fork-only, operator-owned MCP endpoint. No personal credentials or database rows. */
export interface SpaceMemoryConfig {
  spaceId: string;
  url: string;
  slug: string;
}

/** The same canonical comparison for configured and personal endpoints. */
export function normalizeMemoryEndpoint(value: string): string {
  const url = new URL(value.trim());
  if (["localhost", "localhost.", "[::1]"].includes(url.hostname)) url.hostname = "127.0.0.1";
  url.pathname = url.pathname.replace(/\/+$/, "") || "/";
  return url.href;
}

export function spaceMemoryFromEnv(source: NodeJS.ProcessEnv): SpaceMemoryConfig | undefined {
  const raw = source.KOALA_SPACE_MEMORY_MCP_URL?.trim();
  const spaceId = source.KOALA_MEMORY_SPACE_ID?.trim();
  if (!raw || !spaceId) return undefined;
  const slug = source.KOALA_SPACE_MEMORY_MCP_SLUG?.trim() || "memoria-koala";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 64)
    throw new Error(
      "KOALA_SPACE_MEMORY_MCP_SLUG deve contenere lettere minuscole, numeri e trattini (massimo 64 caratteri)",
    );
  let url: URL | undefined;
  if (raw) {
    try {
      url = validateUrl(raw, { allowPrivateEndpoint: true });
      if (sensitiveQueryParameter(url)) throw new Error();
    } catch {
      throw new Error(
        "KOALA_SPACE_MEMORY_MCP_URL deve essere un indirizzo HTTP o HTTPS, senza credenziali, parametri di accesso o frammenti",
      );
    }
    const host = normalizeHost(url.hostname);
    if (isCloudMetadataHost(host) || isCloudMetadataAddress(host) || isLinkLocalAddress(host))
      throw new Error(
        "KOALA_SPACE_MEMORY_MCP_URL non può indicare metadati cloud o indirizzi link-local",
      );
  }
  if (!url || !spaceId) return undefined;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(spaceId))
    throw new Error("KOALA_MEMORY_SPACE_ID deve essere un identificativo di spazio");
  return { spaceId, url: url.href, slug };
}
