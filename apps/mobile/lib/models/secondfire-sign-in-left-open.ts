import { signInLeftOpenText } from "@secondfire/i18n/secondfire-model-sign-in";
import { Alert } from "react-native";

/** The provider did not confirm a disconnect, so its own settings still list the sign-in. */
export function alertSignInLeftOpen(result: { signInLeftOpen?: true }): void {
  if (result.signInLeftOpen) Alert.alert(signInLeftOpenText());
}
