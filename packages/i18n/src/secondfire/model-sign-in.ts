import { ph, t } from "@lingui/core/macro";
import {
  SIGN_IN_ADDRESS_ERROR,
  SIGN_IN_MODEL_ERROR,
  SIGN_IN_OTHER_ACCOUNT_ERROR,
  SIGN_IN_PLAN_REFUSED_ERROR,
  signInReturnsToBrowserHost,
} from "@secondfire/contracts";

/** What to paste when the provider's last page cannot open and its address finishes the sign-in. */
export function pasteAddressCopy(verificationUri: string) {
  if (!signInReturnsToBrowserHost(verificationUri)) return undefined;
  return {
    title: t`The browser ends on a page that does not open. Copy its full address and paste it here.`,
    label: t`Paste address`,
  };
}

export function modelSignInErrorText(message: unknown): string | undefined {
  switch (message) {
    case SIGN_IN_MODEL_ERROR:
      return t`This model is not available with your current sign-in. Choose another model in Settings.`;
    case SIGN_IN_ADDRESS_ERROR:
      return t`Copy the full address of the page that did not open, then start again.`;
    case SIGN_IN_PLAN_REFUSED_ERROR:
      return t`ChatGPT did not let Secondfire use this plan. Start again and allow it.`;
    case SIGN_IN_OTHER_ACCOUNT_ERROR:
      return t`This is a different ChatGPT account. Use the connected one, or add this one as a new connection.`;
  }
}

export function renewedModelWarning() {
  return t`Sign-in renewed. Your saved model is no longer available. Choose another in Settings.`;
}

export function connectedModelText(model: string) {
  return t`Connected with ${ph({ model })}.`;
}

/** Shown after a disconnect the provider did not confirm. */
export function signInLeftOpenText(): string {
  return t`Disconnected here, but the provider did not confirm. Remove Secondfire in your account’s settings there too.`;
}
