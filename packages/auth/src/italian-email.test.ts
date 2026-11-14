import { describe, expect, it } from "vitest";
import { emailLocale, signInCodeEmail } from "./email.js";

describe("Italian email default", () => {
  it.each(["en-US", "de-DE", ""])(
    "ignores Accept-Language %s without a saved choice",
    (language) => {
      const headers = new Headers({ "accept-language": language });
      expect(emailLocale(null, headers)).toBe("it");
      expect(emailLocale("en", headers)).toBe("en");
      expect(emailLocale("it-IT", headers)).toBe("it");
    },
  );

  it("renders the sign-in email in Italian with the shared brand", async () => {
    const email = await signInCodeEmail("prova@example.test", "123456");
    expect(email.html).toContain('lang="it"');
    expect(email.subject).toBe("Il tuo codice di accesso a Koala Manager");
    expect(email.text).toContain("Inserisci questo codice per accedere a Koala Manager:");
    expect(email.text).toContain("123456");
    expect(email.html).not.toContain("Rakazo");
  });
});
