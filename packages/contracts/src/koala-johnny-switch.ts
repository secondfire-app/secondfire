import { KOALA_JOHNNY_CALL_TOOL, KOALA_JOHNNY_TOOL_NAMES } from "./koala-johnny.js";

/**
 * Koala fork, unione 20/11/2026: Johnny needs his account and the direction's bridge, which only
 * the test server has. Every other installation, the owner's copy on the Mac first, runs without
 * him: no call_johnny, no word of Johnny in the agents' system context, no case from «@Johnny».
 * The installation turns him on with KOALA_JOHNNY_ENABLED=true, for the API and the worker alike.
 */
export const KOALA_JOHNNY_ENABLED_ENV = "KOALA_JOHNNY_ENABLED";

/** Off when absent, empty, "false" or "0"; on with "true" or "1". Anything else stops startup. */
export function koalaJohnnyEnabledFromEnv(value: string | undefined): boolean {
  const normalized = value?.trim().toLowerCase() ?? "";
  if (normalized === "" || normalized === "false" || normalized === "0") return false;
  if (normalized === "true" || normalized === "1") return true;
  throw new Error(`Invalid ${KOALA_JOHNNY_ENABLED_ENV}: use true or false`);
}

/**
 * Koala fork, Johnny revisore (21/11/2026): the account that is Johnny in this installation, by its
 * user id (KOALA_JOHNNY_REVIEWER_USER_ID). Only that account may read the chats of a space whose
 * switch is on; an administrator who follows the cases is not Johnny for this. Absent: nobody reads.
 */
export const KOALA_JOHNNY_REVIEWER_ENV = "KOALA_JOHNNY_REVIEWER_USER_ID";

export function koalaJohnnyReviewerFromEnv(value: string | undefined): string | undefined {
  const id = value?.trim() ?? "";
  if (!id) return undefined;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id))
    throw new Error(`Invalid ${KOALA_JOHNNY_REVIEWER_ENV}: use the user id of Johnny's account`);
  return id;
}

/** The built-ins Johnny brings: his own tools, offered only to him, and every agent's call. */
export const KOALA_JOHNNY_BUILTIN_TOOL_NAMES: readonly string[] = [
  ...KOALA_JOHNNY_TOOL_NAMES,
  KOALA_JOHNNY_CALL_TOOL,
];

/** The built-ins to turn off for every run while Johnny is off. */
export function koalaJohnnyDisabledTools(enabled: boolean): readonly string[] {
  return enabled ? [] : KOALA_JOHNNY_BUILTIN_TOOL_NAMES;
}

/**
 * Koala fork, collaudo 21/11/2026: the name that calls Johnny. «@Johnny» written in any chat opens
 * his case (apps/api/src/koala-johnny-call.ts reads the same word), so the people of the «@» menu
 * put him first while the installation has him on.
 */
export const KOALA_JOHNNY_NAME = "Johnny";

export function isKoalaJohnnyName(name: string): boolean {
  return name.trim().toLocaleLowerCase("it") === KOALA_JOHNNY_NAME.toLocaleLowerCase("it");
}
