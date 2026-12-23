import { expect, it } from "vitest";
import {
  secondfireAuthCopy,
  secondfirePairingLinkPlaceholder,
  visibleSecondfireAuthMode,
} from "./auth-copy.js";

it("keeps English and Italian Koala sign-in copy together", () => {
  expect(secondfireAuthCopy("en")).toEqual({
    signIn: "Sign in to Secondfire",
    signUp: "Sign up for Secondfire",
    reset: "Reset your Secondfire password",
    welcome: "Welcome to Secondfire",
  });
  expect(secondfireAuthCopy("it-IT")).toEqual({
    signIn: "Accedi a Secondfire",
    signUp: "Registrati su Secondfire",
    reset: "Reimposta la password di Secondfire",
    welcome: "Benvenuto su Secondfire",
  });
});

it("provides localized Secondfire pairing link placeholders", () => {
  expect(secondfirePairingLinkPlaceholder("en")).toBe("Secondfire pairing link");
  expect(secondfirePairingLinkPlaceholder("it-IT")).toBe("Link di associazione Secondfire");
});

it("routes sign-up to sign-in while registration is closed", () => {
  expect(visibleSecondfireAuthMode("up", true)).toBe("in");
  expect(visibleSecondfireAuthMode("up", false)).toBe("up");
  expect(visibleSecondfireAuthMode("forgot", true)).toBe("forgot");
});
