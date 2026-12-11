import type { AuthMode } from "@rakazo/core";

const english = {
  signIn: "Sign in to Koala Team",
  signUp: "Sign up for Koala Team",
  reset: "Reset your Koala Team password",
  welcome: "Welcome to Koala Team",
};

const italian = {
  signIn: "Accedi a Koala Team",
  signUp: "Registrati su Koala Team",
  reset: "Reimposta la password di Koala Team",
  welcome: "Benvenuto su Koala Team",
};

export function koalaAuthCopy(locale: string) {
  return locale.split("-")[0] === "it" ? italian : english;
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
