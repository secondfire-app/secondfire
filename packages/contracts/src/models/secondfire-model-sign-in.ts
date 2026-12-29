/** The person pasted something other than the address the browser was sent to. */
export const SIGN_IN_ADDRESS_ERROR =
  "Copy the full address of the page that did not open, then start again.";
/** They signed in but did not let this app use their plan. */
export const SIGN_IN_PLAN_REFUSED_ERROR =
  "ChatGPT did not let Secondfire use this plan. Start again and allow it.";
/** Signing in again must not move a saved connection to someone else's account. */
export const SIGN_IN_OTHER_ACCOUNT_ERROR =
  "This is a different ChatGPT account. Use the connected one, or add this one as a new connection.";

export const SIGN_IN_MODEL_ERROR =
  "This model is not available with your current sign-in. Choose another model in Settings.";

const SIGN_IN_ERRORS = [
  SIGN_IN_ADDRESS_ERROR,
  SIGN_IN_PLAN_REFUSED_ERROR,
  SIGN_IN_OTHER_ACCOUNT_ERROR,
];

/** The failure as written when it is one of ours. A provider's own words never match. */
export function signInErrorText(message: string): string | undefined {
  return SIGN_IN_ERRORS.find((text) => text === message);
}

/**
 * Whether the provider sends the browser back to the computer it runs on. Unless an app listens
 * there, that page does not open and its address is what finishes the sign-in.
 */
export function signInReturnsToBrowserHost(verificationUri: string): boolean {
  const redirect = new URL(verificationUri).searchParams.get("redirect_uri") ?? "";
  return URL.canParse(redirect) && new URL(redirect).hostname === "127.0.0.1";
}
