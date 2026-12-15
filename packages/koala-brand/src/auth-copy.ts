import type { AuthMode } from "@rakazo/core";

const english = {
  signIn: "Sign in to Pixel",
  signUp: "Sign up for Pixel",
  reset: "Reset your Pixel password",
  welcome: "Welcome to Pixel",
};

const italian = {
  signIn: "Accedi a Pixel",
  signUp: "Registrati su Pixel",
  reset: "Reimposta la password di Pixel",
  welcome: "Benvenuto su Pixel",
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
