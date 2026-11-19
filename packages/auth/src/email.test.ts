import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { INVITED_TRIAL_WEEKS } from "@rakazo/contracts";
import { describe, expect, it } from "vitest";
import { agentImportEmail } from "./agent-import-email.js";
import {
  accountDeletionEmail,
  CATALOGS,
  emailLocale,
  emailText,
  identityCodeEmail,
  passwordResetEmail,
  signInCodeEmail,
  verificationEmail,
} from "./email.js";
import { homeDeletionEmail } from "./home-deletion-email.js";
import { modelConnectionEmail } from "./model-connection-email.js";
import {
  organizationInvitationEmail,
  spaceInvitationEmail,
} from "./organization-invitation-email.js";
import {
  integrationClaimConfirmEmail,
  pluginSubmissionAdminEmail,
  pluginSubmissionReceivedEmail,
  pluginSubmissionReviewedEmail,
} from "./plugin-submission-email.js";
import { referralEmail } from "./referral-email.js";
import { welcomeEmail } from "./welcome-email.js";

describe("account email templates", () => {
  const url = "https://app.example.test/verify?token=fake-token&callbackURL=%2Fsign-in";

  it.each([
    ["verification", () => verificationEmail("user@example.test", url)],
    [
      "password reset",
      () => passwordResetEmail({ id: "user-1", email: "user@example.test", name: "Test" }, url),
    ],
  ] as const)("preserves the exact %s link in HTML and text", async (_name, create) => {
    const message = await create();
    expect(message.to).toBe("user@example.test");
    expect(message.text).toContain(url);
    expect(message.html).toContain(`href="${url.replaceAll("&", "&amp;")}"`);
  });

  it.each([signInCodeEmail, accountDeletionEmail])(
    "escapes code content and includes a plain-text fallback",
    async (create) => {
      const message = await create("user@example.test", "<script>fake-code</script>");
      expect(message.text).toContain("<script>fake-code</script>");
      expect(message.html).toContain("&lt;script&gt;fake-code&lt;/script&gt;");
      expect(message.html).not.toContain("<script>");
      expect(message.html).not.toContain("<a ");
    },
  );
});

// Every template must retain the same layout and a text alternative.
it("shares the layout across account, product and marketplace emails", async () => {
  const user = { id: "user-1", name: "Alex", email: "alex@example.com" };
  const url = "https://app.example.com";
  const messages = await Promise.all([
    verificationEmail(user.email, url),
    signInCodeEmail(user.email, "123456"),
    passwordResetEmail(user, url),
    accountDeletionEmail(user.email, "123456"),
    identityCodeEmail(user.email, "123456"),
    welcomeEmail(user, url),
    homeDeletionEmail(user, new Date(), "plan-ended", url),
    homeDeletionEmail(user, new Date(), "unused", url),
    referralEmail(user, url, url),
    modelConnectionEmail(user, { webOrigin: url, unsubscribeUrl: url }),
    agentImportEmail(user, { webOrigin: url, unsubscribeUrl: url }),
    organizationInvitationEmail(user.email, {
      organizationName: "Acme",
      inviterName: "Sam",
      url,
    }),
    pluginSubmissionReceivedEmail(user.email),
    integrationClaimConfirmEmail(user.email, url),
    pluginSubmissionAdminEmail(
      user.email,
      { name: "Example plugin", source: "https://example.com/plugin", email: user.email },
      url,
    ),
    pluginSubmissionReviewedEmail({
      email: user.email,
      name: "Example plugin",
      status: "approved",
      reason: null,
    }),
    pluginSubmissionReviewedEmail({
      email: user.email,
      name: "Example plugin",
      status: "rejected",
      reason: "Example reason",
    }),
  ]);
  for (const message of messages) {
    expect(message.html!.match(/class="email-card"/g)).toHaveLength(1);
    expect(message.html).toContain('role="presentation"');
    expect(message.text.length).toBeGreaterThan(0);
    expect([message.subject, message.text, message.html].join(" ")).not.toMatch(
      /Rakazo|rakazo\.com|elie222|Elie/,
    );
    expect(message.text).not.toContain("<table");
  }
});

describe("email languages", () => {
  const headers = (value: string) => new Headers({ "accept-language": value });

  it("uses saved languages and otherwise Italian regardless of request preferences", () => {
    for (const language of [
      "en-US",
      "de-DE",
      "pl-PL",
      "zh_Hans_CN",
      "fr;q=0.8,de;q=0.5",
      "*",
      "",
      "de;q=bogus",
    ]) {
      expect(emailLocale(null, headers(language))).toBe("it");
      expect(emailLocale("en", headers(language))).toBe("en");
      expect(emailLocale("pl-PL", headers(language))).toBe("pl");
      expect(emailLocale("it-IT", headers(language))).toBe("it");
    }
    expect(emailLocale(null, null)).toBe("it");
  });

  it("renders Polish account emails with exact links, escaped codes and names", async () => {
    const url = "https://app.example.test/reset?token=fake&callbackURL=%2Fsign-in";
    const name = "Żaneta <Account>";
    const code = "<123456>";
    const user = { id: "user-1", email: "user@example.test", name };
    const locale = emailLocale("pl-PL");
    const messages = await Promise.all([
      verificationEmail(user.email, url, locale),
      signInCodeEmail(user.email, code, locale),
      passwordResetEmail(user, url, locale),
      accountDeletionEmail(user.email, code, locale),
      identityCodeEmail(user.email, code, locale),
    ]);
    for (const message of messages) {
      expect(message.html).toContain('lang="pl"');
      expect(message.html).toContain('dir="ltr"');
      expect(Object.values(CATALOGS.pl!)).toContain(message.subject);
      expect(message.text).not.toMatch(/\{\w+\}/);
    }
    for (const index of [0, 2]) {
      expect(messages[index]?.text).toContain(url);
      expect(messages[index]?.html).toContain(`href="${url.replaceAll("&", "&amp;")}"`);
    }
    for (const index of [1, 3, 4]) {
      expect(messages[index]?.text).toContain(code);
      expect(messages[index]?.html).toContain("&lt;123456&gt;");
      expect(messages[index]?.html).not.toContain(code);
    }
    expect(messages[2]?.text).toContain(name);
    expect(messages[2]?.html).toContain("Żaneta &lt;Account&gt;");
  });

  it("interpolates Polish product emails without changing dates, names or unsubscribe links", async () => {
    const user = { id: "user-1", email: "user@example.test", name: "Żaneta" };
    const url = "https://app.example.test";
    const unsubscribeUrl = `${url}/unsubscribe?token=fake-token`;
    const deletionDate = new Date("2030-01-15T00:00:00Z");
    const deletion = await homeDeletionEmail(user, deletionDate, "plan-ended", url, "pl");
    const welcome = await welcomeEmail(user, unsubscribeUrl, "pl");
    const referral = await referralEmail(user, url, unsubscribeUrl, "pl");
    const name = "Example <Plugin>";
    const plugin = await pluginSubmissionReviewedEmail(
      { email: user.email, name, status: "approved", reason: null },
      "pl",
    );
    for (const message of [deletion, welcome, referral, plugin]) {
      expect(message.html).toContain('lang="pl"');
      expect(message.html).toContain('dir="ltr"');
      expect(message.text).not.toMatch(/\{\w+\}/);
    }
    const formattedDate = new Intl.DateTimeFormat("pl", {
      dateStyle: "long",
      timeZone: "UTC",
    }).format(deletionDate);
    expect(deletion.text).toContain(formattedDate);
    expect(referral.text).toContain(String(INVITED_TRIAL_WEEKS));
    expect(plugin.subject).toContain(name);
    expect(plugin.text).toContain(name);
    expect(plugin.html).toContain("Example &lt;Plugin&gt;");
    for (const message of [welcome, referral]) {
      expect(message.text).toContain(user.name);
      expect(message.text).toContain(unsubscribeUrl);
      expect(message.headers?.["List-Unsubscribe"]).toBe(`<${unsubscribeUrl}>`);
    }
  });

  it("writes a code email in Spanish", async () => {
    const message = await signInCodeEmail("user@example.test", "123456", "es");
    expect(message.subject).toBe("Tu código para iniciar sesión en Koala Manager");
    expect(message.html).toContain('lang="es"');
    expect(message.text).toContain("Introduce este código para iniciar sesión en Koala Manager:");
    expect(message.html).toContain('dir="ltr"');
  });

  it("lays a right-to-left language out right to left", async () => {
    const message = await signInCodeEmail("user@example.test", "123456", "he");
    expect(message.html).toContain('lang="he"');
    expect(message.html).toContain('dir="rtl"');
  });

  it("greets by name in Spanish and keeps English as written", async () => {
    const user = { id: "user-1", email: "user@example.test", name: "Ana" };
    expect((await passwordResetEmail(user, "https://example.test/r", "es")).text).toContain(
      "Hola, Ana:",
    );
    const english = await welcomeEmail(user, "https://example.test/u", "en");
    expect(english.subject).toBe("Welcome to Koala Manager");
    expect(english.text).toContain("Hi Ana,");
    expect(english.text).not.toContain("also has apps");
    expect(english.text).not.toContain("github.com");
  });

  it("names a Space invitation's Space, never an organization, in every language", async () => {
    const invitation = { spaceName: "Clients", inviterName: "Ana", url: "https://example.test/i" };
    const english = await spaceInvitationEmail("guest@example.test", invitation);
    expect(english.subject).toBe("Ana invited you to Clients on Koala Manager");
    expect(english.text).toContain("This invitation expires in 7 days.");
    expect(english.text).not.toContain("Sign in with this email address");
    const turkish = await spaceInvitationEmail("guest@example.test", invitation, "tr");
    expect(turkish.subject).toBe("Ana sizi Koala Manager'da Clients alanına davet etti");
    expect(turkish.text).not.toContain("kuruluş");
  });

  it.each(Object.entries(CATALOGS))(
    "preserves every email key and its placeholders in %s, with English fallback",
    (_locale, catalog) => {
      const dir = dirname(fileURLToPath(import.meta.url));
      const ids = readdirSync(dir)
        .filter((file) => file.endsWith(".tsx"))
        .flatMap((file) =>
          [...readFileSync(join(dir, file), "utf8").matchAll(/say\(\s*("(?:[^"\\]|\\.)*")/g)].map(
            (match) => JSON.parse(match[1] ?? '""') as string,
          ),
        );
      expect(ids.length).toBeGreaterThan(30);
      const placeholders = (text: string) => [...text.matchAll(/\{\w+\}/g)].map(String).sort();
      for (const id of ids) {
        expect(Object.hasOwn(catalog, id), id).toBe(true);
        if (_locale === "it" || catalog[id]) {
          expect(catalog[id], id).toBeTruthy();
          expect(placeholders(catalog[id] ?? ""), id).toEqual(placeholders(id));
        } else {
          expect(catalog[id], id).toBe("");
          expect(emailText(_locale)(id), id).toBe(id.replaceAll("Rakazo", "Koala Manager"));
        }
      }
    },
  );
});

// Render each available email language through the real common layout.
it.each(["en", ...Object.keys(CATALOGS)])(
  "keeps the upstream brand out of rendered %s email",
  async (locale) => {
    expect(JSON.stringify(Object.values(CATALOGS[locale] ?? {}))).not.toContain("Rakazo");
    for (const email of await Promise.all([
      signInCodeEmail("invented@example.test", "123456", locale),
      welcomeEmail(
        { name: "Example", email: "invented@example.test" },
        "https://koalamanager.com/unsubscribe",
        locale,
      ),
    ])) {
      expect([email.subject, email.text, email.html].join(" ")).not.toMatch(
        /Rakazo|rakazo\.com|elie222|Elie/,
      );
      expect(email.html).toContain("Koala Manager");
    }
  },
);

it("asks for one thing in the model connection email: the connect step", async () => {
  const unsubscribeUrl = "https://app.example.test/unsubscribe?token=fake-token";
  const message = await modelConnectionEmail(
    { name: "Ana", email: "user@example.test" },
    { webOrigin: "https://app.example.test", unsubscribeUrl },
  );
  expect(message.subject).toBe("Collega un modello per iniziare a usare Koala Manager");
  expect(message.text).toContain("Ciao Ana,");
  expect(message.text.replace(/\s+/g, " ")).toContain(
    "I tuoi agenti in Koala Manager possono rispondere dopo che hai collegato un modello.",
  );
  expect(message.text.replace(/\s+/g, " ")).toContain(
    "Accedi con il tuo abbonamento ChatGPT o Claude oppure incolla una chiave API.",
  );
  const links = [...message.html!.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
  expect(links).toEqual([
    "https://app.example.test/sign-in?next=%2Fonboarding%2Fmodel",
    unsubscribeUrl,
  ]);
  expect(message.headers?.["List-Unsubscribe"]).toBe(`<${unsubscribeUrl}>`);
  const german = await modelConnectionEmail(
    { name: "Ana", email: "user@example.test" },
    { webOrigin: "https://app.example.test", unsubscribeUrl },
    "de",
  );
  expect(german.subject).toBe("Verbinde ein Modell, um mit Koala Manager loszulegen");
  expect(german.text).toContain("Your agents in Koala Manager can reply once you connect a model.");
  expect(german.text).toContain("Abo von ChatGPT oder Claude");
});

it("asks for one thing in the agent import email: opening the import", async () => {
  const unsubscribeUrl = "https://app.example.test/unsubscribe?token=fake-token";
  const message = await agentImportEmail(
    { name: "Ana", email: "user@example.test" },
    { webOrigin: "https://app.example.test", unsubscribeUrl },
  );
  expect(message.subject).toBe("Porta il tuo assistente in Koala Manager");
  expect(message.text).toContain("Ciao Ana,");
  expect(message.text).toContain("Hai già un assistente in Grok Bot, Hermes o OpenClaw?");
  const links = [...message.html!.matchAll(/href="([^"]+)"/g)].map((match) => match[1]);
  expect(links).toEqual(["https://app.example.test/sign-in?next=%2Fapp%3Fimport", unsubscribeUrl]);
  expect(message.headers?.["List-Unsubscribe"]).toBe(`<${unsubscribeUrl}>`);
});
