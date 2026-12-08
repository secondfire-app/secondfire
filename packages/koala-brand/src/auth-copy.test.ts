import { expect, it } from "vitest";
import { koalaAuthCopy, visibleKoalaAuthMode } from "./auth-copy.js";

it("keeps English and Italian Koala sign-in copy together", () => {
  expect(koalaAuthCopy("en")).toEqual({
    signIn: "Sign in to Koala Team",
    signUp: "Sign up for Koala Team",
    reset: "Reset your Koala Team password",
    welcome: "Welcome to Koala Team",
  });
  expect(koalaAuthCopy("it-IT")).toEqual({
    signIn: "Accedi a Koala Team",
    signUp: "Registrati su Koala Team",
    reset: "Reimposta la password di Koala Team",
    welcome: "Benvenuto su Koala Team",
  });
});

it("routes sign-up to sign-in while registration is closed", () => {
  expect(visibleKoalaAuthMode("up", true)).toBe("in");
  expect(visibleKoalaAuthMode("up", false)).toBe("up");
  expect(visibleKoalaAuthMode("forgot", true)).toBe("forgot");
});
