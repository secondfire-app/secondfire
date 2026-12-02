import { ClientError } from "@rakazo/core";

export type KoalaPostizProfile = { externalWorkspaceId: string; externalProfileId: string };
const hosts = new Set(["mcp.postiz.com", "api.postiz.com"]);

export function isKoalaPostizHost(endpoint: string | null | undefined) {
  return Boolean(endpoint && URL.canParse(endpoint) && hosts.has(new URL(endpoint).hostname));
}
export function isKoalaPostizEndpoint(endpoint: string | null | undefined) {
  if (!isKoalaPostizHost(endpoint)) return false;
  const url = new URL(endpoint!);
  return (
    url.protocol === "https:" &&
    !url.port &&
    !url.username &&
    !url.password &&
    url.pathname === "/mcp-oauth-dynamic" &&
    !url.search &&
    !url.hash
  );
}
function denied() {
  return new ClientError(
    "FORBIDDEN",
    "Questo invio richiede il permesso per il profilo social selezionato.",
  );
}

/** The upstream schedule tool accepts a batch. Authorize the complete batch before the first outgoing request. */
export function assertKoalaPostizPublish(
  profile: KoalaPostizProfile,
  name: string,
  args: Record<string, unknown>,
) {
  const posts = args.socialPost;
  if (
    name !== "schedulePostTool" ||
    !Array.isArray(posts) ||
    !posts.length ||
    !posts.every(
      (item) =>
        item && typeof item === "object" && item.integrationId === profile.externalProfileId,
    )
  )
    throw denied();
}

/** Only fixed Postiz API destinations receive the grant, including when a provider sends a redirect. */
export async function verifyKoalaPostizAccount(
  profile: KoalaPostizProfile,
  token: string,
  fetcher: typeof fetch = fetch,
) {
  const read = async (path: "me" | "integrations") => {
    const response = await fetcher("https://api.postiz.com/public/v1/" + path, {
      headers: { authorization: "Bearer " + token, accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok)
      throw new ClientError("FORBIDDEN", "Postiz non ha confermato il collegamento.");
    return response.json();
  };
  const identity = await read("me");
  if (identity?.organization?.id !== profile.externalWorkspaceId)
    throw new ClientError("FORBIDDEN", "Lo spazio Postiz collegato è diverso da quello assegnato.");
  const profiles = await read("integrations");
  if (
    !Array.isArray(profiles) ||
    !profiles.some((row) => row?.id === profile.externalProfileId && row.disabled !== true)
  )
    throw new ClientError(
      "FORBIDDEN",
      "Il profilo social assegnato non è disponibile in questo spazio Postiz.",
    );
}
