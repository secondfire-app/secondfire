import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import type { Browser, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { KoalaChatShareResult, KoalaChatSharing } from "@rakazo/contracts";

const fixturePath = process.env.KOALA_USE_FIXTURE;
test.skip(
  !fixturePath,
  "Requires the isolated API, restricted PostgreSQL role and invented accounts",
);
const fixture = fixturePath
  ? (JSON.parse(readFileSync(fixturePath, "utf8")) as {
      origin: string;
      spaceId: string;
      botId: string;
      password: string;
      accounts: Record<string, { email: string; userId: string }>;
    })
  : null!;
const artifacts = process.env.KOALA_USE_ARTIFACTS!;

async function session(browser: Browser, person: string, width: number, dark: boolean) {
  const context = await browser.newContext({
    viewport: { width, height: width === 393 ? 852 : 860 },
    locale: "it-IT",
    colorScheme: dark ? "dark" : "light",
    hasTouch: width === 393,
    baseURL: fixture.origin,
  });
  const failures: Array<{ url: string; status: number }> = [];
  const page = await context.newPage();
  page.on("response", (response) => {
    if (response.status() >= 400) failures.push({ url: response.url(), status: response.status() });
  });
  const login = await page.request.post("/api/auth/sign-in/email", {
    headers: { origin: fixture.origin },
    data: { email: fixture.accounts[person]!.email, password: fixture.password },
  });
  expect(login.status()).toBe(200);
  await context.addInitScript(
    ({ spaceId, dark }) => {
      localStorage.setItem("rakazo:space-id", spaceId);
      localStorage.setItem("rakazo.uiLocale", "it");
      localStorage.setItem("rakazo.uiAppearance", dark ? "dark" : "light");
    },
    { spaceId: fixture.spaceId, dark },
  );
  return { context, page, failures };
}
async function service<T>(page: Page, route: string, input: unknown = {}): Promise<T> {
  const response = await page.request.post(`/rpc/${route}`, {
    headers: { "x-rakazo-space-id": fixture.spaceId, origin: fixture.origin },
    data: { json: input },
  });
  expect(response.status(), `${route}: ${await response.text()}`).toBe(200);
  return (await response.json()).json as T;
}
async function fresh(page: Page, title: string) {
  const chat = await service<{ threadId: string }>(page, "koalaChats/create", {
    botId: fixture.botId,
    clientNonce: crypto.randomUUID(),
  });
  await service(page, "koalaChats/rename", { threadId: chat.threadId, title });
  await page.goto(`/app/${fixture.botId}?chat=${chat.threadId}`);
  await expect(page.locator("[data-koala-chat-title]")).toContainText(title);
  return chat.threadId;
}
async function send(page: Page, text: string) {
  const sent = page.waitForResponse(
    (response) =>
      response.url().endsWith("/rpc/threads/send") && response.request().method() === "POST",
  );
  await page.locator('textarea[name="chat-message"]').fill(text);
  await page.getByRole("button", { name: "Invia", exact: true }).click();
  expect((await sent).status()).toBe(200);
}
async function share(page: Page, threadId: string, includeN: boolean) {
  const view = await service<KoalaChatSharing>(page, "koalaChats/sharing", { threadId });
  const input = {
    threadId,
    version: view.chat.version,
    recipients: includeN ? [{ kind: "user", id: fixture.accounts.N!.userId }] : [],
  };
  const result = await service<KoalaChatShareResult>(page, "koalaChats/setSharing", input);
  if (!result.saved)
    await service(page, "koalaChats/setSharing", { ...input, warningToken: result.warningToken });
}
async function capture(page: Page, name: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: `${artifacts}/vero-${name}.png`, animations: "disabled" });
}
for (const width of [393, 1280])
  for (const dark of [false, true]) {
    test(`private memory, sharing, revocation and explicit publication ${width} ${dark ? "dark" : "light"}`, async ({
      browser,
    }) => {
      mkdirSync(artifacts, { recursive: true });
      const m = await session(browser, "M", width, dark);
      const n = await session(browser, "N", width, dark);
      const id = `renewal-${width}-${dark ? "dark" : "light"}-${Date.now()}`;
      const variant = `${width}-${dark ? "scuro" : "chiaro"}`;
      try {
        const source = await fresh(m.page, "Rinnovo riservato");
        await send(m.page, `KOALA_USE_STORE ${id}`);
        await expect(
          m.page
            .getByTestId("message-bot-bubble")
            .getByText("Ricordo salvato per chi legge questa chat.", { exact: true }),
        ).toBeVisible({ timeout: 30000 });
        await capture(m.page, `ricordo-privato-m-${variant}`);
        await fresh(n.page, "Verifica senza accesso");
        await send(n.page, `KOALA_USE_RECALL ${id}`);
        await expect(
          n.page
            .getByTestId("message-bot-bubble")
            .getByText("Nessun ricordo riservato disponibile.", { exact: true }),
        ).toBeVisible({ timeout: 30000 });
        await expect(
          n.page
            .getByTestId("message-bot-bubble")
            .getByText(`Ricordo disponibile: PRIVATE-${id}`, { exact: true }),
        ).toHaveCount(0);
        await capture(n.page, `ricordo-assente-n-${variant}`);
        await share(m.page, source, true);
        await fresh(n.page, "Verifica dopo condivisione");
        await send(n.page, `KOALA_USE_RECALL ${id}`);
        await expect(
          n.page
            .getByTestId("message-bot-bubble")
            .getByText(`Ricordo disponibile: PRIVATE-${id}`, { exact: true }),
        ).toBeVisible({ timeout: 30000 });
        await capture(n.page, `ricordo-condiviso-n-${variant}`);
        await share(m.page, source, false);
        await fresh(n.page, "Verifica dopo revoca");
        await send(n.page, `KOALA_USE_RECALL ${id}`);
        await expect(
          n.page
            .getByTestId("message-bot-bubble")
            .getByText("Nessun ricordo riservato disponibile.", { exact: true }),
        ).toBeVisible({ timeout: 30000 });
        await capture(n.page, `ricordo-revocato-n-${variant}`);
        await send(m.page, `KOALA_USE_PUBLISH ${id}`);
        await expect(
          m.page.getByText("Lo vedranno tutti quelli che usano Legale.", { exact: true }),
        ).toBeVisible({ timeout: 30000 });
        await expect(m.page.locator("pre").filter({ hasText: `PRIVATE-${id}` })).toBeVisible();
        await capture(m.page, `permesso-rendi-comune-${variant}`);
        // The pending proposal must not become common before the human answers.
        await fresh(n.page, "Verifica prima del sì");
        await send(n.page, `KOALA_USE_RECALL ${id}`);
        await expect(
          n.page
            .getByTestId("message-bot-bubble")
            .getByText("Nessun ricordo riservato disponibile.", { exact: true }),
        ).toBeVisible({ timeout: 30000 });
        await m.page.getByRole("button", { name: "Consenti una volta", exact: true }).click();
        await expect(
          m.page
            .getByTestId("message-bot-bubble")
            .getByText("Richiesta di pubblicazione completata.", { exact: true }),
        ).toBeVisible({ timeout: 30000 });
        await fresh(n.page, "Verifica ricordo comune");
        await send(n.page, `KOALA_USE_RECALL ${id}`);
        await expect(
          n.page
            .getByTestId("message-bot-bubble")
            .getByText(`Ricordo disponibile: PRIVATE-${id}`, { exact: true }),
        ).toBeVisible({ timeout: 30000 });
        await capture(n.page, `ricordo-comune-n-${variant}`);
        expect(m.failures).toEqual([]);
        expect(n.failures).toEqual([]);
      } finally {
        writeFileSync(
          `${artifacts}/rete-${variant}.json`,
          JSON.stringify({ M: m.failures, N: n.failures }, null, 2),
        );
        await m.context.close();
        await n.context.close();
      }
    });
  }
