import { expect, it } from "vitest";
import { koalaAuthCopy, visibleKoalaAuthMode } from "./auth-copy.js";

it("keeps English and Italian Koala sign-in copy together", () => {
  expect(koalaAuthCopy("en")).toEqual({
    signIn: "Sign in to Pixel",
    signUp: "Sign up for Pixel",
    reset: "Reset your Pixel password",
    welcome: "Welcome to Pixel",
  });
  expect(koalaAuthCopy("it-IT")).toEqual({
    signIn: "Accedi a Pixel",
    signUp: "Registrati su Pixel",
    reset: "Reimposta la password di Pixel",
    welcome: "Benvenuto su Pixel",
  });
});

it("routes sign-up to sign-in while registration is closed", () => {
  expect(visibleKoalaAuthMode("up", true)).toBe("in");
  expect(visibleKoalaAuthMode("up", false)).toBe("up");
  expect(visibleKoalaAuthMode("forgot", true)).toBe("forgot");
});
