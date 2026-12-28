import type { AuthMode } from "@secondfire/core";

const english = {
  signIn: "Sign in to Secondfire",
  signUp: "Sign up for Secondfire",
  reset: "Reset your Secondfire password",
  welcome: "Welcome to Secondfire",
};

const italian = {
  signIn: "Accedi a Secondfire",
  signUp: "Registrati su Secondfire",
  reset: "Reimposta la password di Secondfire",
  welcome: "Benvenuto su Secondfire",
};

export function secondfireAuthCopy(locale: string) {
  return locale.split("-")[0] === "it" ? italian : english;
}

export function secondfirePairingLinkPlaceholder(locale: string): string {
  return locale.split("-")[0] === "it"
    ? "Link di associazione Secondfire"
    : "Secondfire pairing link";
}

export function secondfireAuthTitle(locale: string, mode: AuthMode, chooser: boolean): string {
  const copy = secondfireAuthCopy(locale);
  if (chooser) return copy.welcome;
  if (mode === "in") return copy.signIn;
  return mode === "up" ? copy.signUp : copy.reset;
}

export function visibleSecondfireAuthMode(mode: AuthMode, registrationClosed: boolean): AuthMode {
  return registrationClosed && mode === "up" ? "in" : mode;
}
