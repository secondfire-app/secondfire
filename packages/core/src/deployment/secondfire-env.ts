type EnvSource = Readonly<Record<string, string | undefined>>;

function defaultEnv(): EnvSource {
  return typeof process !== "undefined" && process.env ? process.env : {};
}

/**
 * Reads a Secondfire environment variable with 1:1 fallback to its legacy `KOALA_*` name.
 * Treats an empty `SECONDFIRE_*` string as unset so Compose pass-through (`${SECONDFIRE_X:-${KOALA_X:-}}`)
 * and shell environments behave identically. Never logs values.
 */
export function readSecondfireEnv(
  suffix: string,
  source: EnvSource = defaultEnv(),
): string | undefined {
  const next = source[`SECONDFIRE_${suffix}`];
  if (next !== undefined && next !== "") return next;
  return source[`KOALA_${suffix}`];
}

/**
 * Reads a Secondfire environment variable where an explicit empty string is meaningful
 * (such as `DISABLED_WORKSPACE_APPS=""` meaning "disable nothing").
 * Falls back to `KOALA_*` only when `SECONDFIRE_*` is `undefined`.
 */
export function readSecondfireEnvExact(
  suffix: string,
  source: EnvSource = defaultEnv(),
): string | undefined {
  const next = source[`SECONDFIRE_${suffix}`];
  return next !== undefined ? next : source[`KOALA_${suffix}`];
}

/** Returns true when `SECONDFIRE_PILOT` (or fallback `KOALA_PILOT`) equals `"1"`. */
export function isSecondfirePilot(source: EnvSource = defaultEnv()): boolean {
  return readSecondfireEnv("PILOT", source) === "1";
}
