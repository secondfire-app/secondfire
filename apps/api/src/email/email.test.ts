import { describe, expect, it } from "vitest";
import { loadEnv } from "../env.js";
import { apiEmail, configuredEmailProvider } from "./email.js";

const smtp = { smtpUrl: "smtps://smtp.example.test", emailFrom: "hello@example.test" };

describe("configuredEmailProvider", () => {
  it.each([false, true])(
    "leaves lifecycle mail off without configuration (single process: %s)",
    (singleProcess) => {
      const env = loadEnv({
        NODE_ENV: "test",
        DATABASE_URL: "postgresql://invented:invented@127.0.0.1:55453/invented",
        BETTER_AUTH_SECRET: "invented-auth-secret-that-is-at-least-32-chars",
      });
      const configured = apiEmail(env, { singleProcess });
      expect(configured.email).toBeUndefined();
      expect(configured.botEmail).toBeUndefined();
      expect(configured.localEmailEmulator).toBeUndefined();
      expect(configured.lifecycleEmailKinds).toEqual([]);
    },
  );
  it("keeps email optional and existing SMTP configurations working", () => {
    expect(configuredEmailProvider({ smtpUrl: undefined, emailFrom: undefined })).toBeUndefined();
    expect(configuredEmailProvider(smtp)?.describe().id).toBe("smtp");
    expect(configuredEmailProvider({ ...smtp, emailProvider: "none" })).toBeUndefined();
  });

  it("selects the Resend API explicitly even with old SMTP settings present", () => {
    expect(
      configuredEmailProvider({
        ...smtp,
        emailProvider: "resend",
        emailApiKey: "fake-key",
      })?.describe().id,
    ).toBe("resend");
  });

  it("rejects unknown or incomplete configurations instead of disabling recovery silently", () => {
    expect(() => configuredEmailProvider({ ...smtp, emailProvider: "typo" })).toThrow(
      "EMAIL_PROVIDER",
    );
    expect(() => configuredEmailProvider({ ...smtp, emailProvider: "resend" })).toThrow(
      "EMAIL_API_KEY",
    );
    expect(() =>
      configuredEmailProvider({ smtpUrl: undefined, emailFrom: undefined, emailProvider: "smtp" }),
    ).toThrow("SMTP_URL");
  });
});
