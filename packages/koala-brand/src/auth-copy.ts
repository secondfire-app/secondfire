import type { AuthMode } from "@rakazo/core";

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

export function koalaAuthCopy(locale: string) {
  return locale.split("-")[0] === "it" ? italian : english;
}

export function koalaPairingLinkPlaceholder(locale: string): string {
  return locale.split("-")[0] === "it"
    ? "Link di associazione Secondfire"
    : "Secondfire pairing link";
}

export function koalaAuthTitle(locale: string, mode: AuthMode, chooser: boolean): string {
  const copy = koalaAuthCopy(locale);
  if (chooser) return copy.welcome;
  if (mode === "in") return copy.signIn;
  return mode === "up" ? copy.signUp : copy.reset;
}

export function visibleKoalaAuthMode(mode: AuthMode, registrationClosed: boolean): AuthMode {
  return registrationClosed && mode === "up" ? "in" : mode;
}
