import { expect, it } from "vitest";
import {
  koalaAuthCopy,
  koalaPairingLinkPlaceholder,
  visibleKoalaAuthMode,
} from "./auth-copy.js";

it("keeps English and Italian Koala sign-in copy together", () => {
  expect(koalaAuthCopy("en")).toEqual({
    signIn: "Sign in to Secondfire",
    signUp: "Sign up for Secondfire",
    reset: "Reset your Secondfire password",
    welcome: "Welcome to Secondfire",
  });
  expect(koalaAuthCopy("it-IT")).toEqual({
    signIn: "Accedi a Secondfire",
    signUp: "Registrati su Secondfire",
    reset: "Reimposta la password di Secondfire",
    welcome: "Benvenuto su Secondfire",
  });
});

it("provides localized Secondfire pairing link placeholders", () => {
  expect(koalaPairingLinkPlaceholder("en")).toBe("Secondfire pairing link");
  expect(koalaPairingLinkPlaceholder("it-IT")).toBe("Link di associazione Secondfire");
});

it("routes sign-up to sign-in while registration is closed", () => {
  expect(visibleKoalaAuthMode("up", true)).toBe("in");
  expect(visibleKoalaAuthMode("up", false)).toBe("up");
  expect(visibleKoalaAuthMode("forgot", true)).toBe("forgot");
});
