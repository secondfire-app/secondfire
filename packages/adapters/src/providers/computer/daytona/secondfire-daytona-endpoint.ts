const CLOUD_V0_API_URL = "https://app.daytona.io/api";

function endpoint(value: string | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed) return undefined;
  return trimmed.replace(
    /^([^:]+):\/\/([^/]+)(.*)$/,
    (_match, scheme: string, host: string, rest: string) => {
      return `${scheme.toLowerCase()}://${host.toLowerCase()}${rest}`;
    },
  );
}

/**
 * SDK 2.x does not send the key to DAYTONA_API_URL. It uses DAYTONA_V0_API_URL, or Daytona Cloud
 * when that is unset. Refuse before the client exists when those addresses differ.
 */
export function assertDaytonaKeyStaysOnConfiguredUrl(
  env: Record<string, string | undefined> = process.env,
): void {
  const configured = endpoint(env.DAYTONA_API_URL);
  if (!configured) return;
  const actual = endpoint(env.DAYTONA_V0_API_URL) ?? CLOUD_V0_API_URL;
  if (configured === actual) return;
  throw new Error(
    `DAYTONA_API_URL is ${configured}, but this Daytona SDK would send DAYTONA_API_KEY to ${actual}. Set DAYTONA_V0_API_URL to the same address and use a key for that endpoint, or unset DAYTONA_API_URL to use Daytona Cloud. The key was not sent.`,
  );
}
