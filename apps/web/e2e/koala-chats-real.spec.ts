import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Browser, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";
import type { KoalaChatShareResult, KoalaChatSharing } from "@rakazo/contracts";

const fixturePath = process.env.KOALA_CHATS_FIXTURE;
test.skip(
  !fixturePath,
  "Requires the isolated Koala chats API, restricted database role and invented fixture",
);
const fixture = fixturePath
  ? (JSON.parse(readFileSync(fixturePath, "utf8")) as {
      origin: string;
      spaceId: string;
      password: string;
      chat: string;
      other: string;
      shared: string;
      single: string;
      primary: string;
      bots: Record<string, string>;
      teams: { sales: string; hidden: string };
      boundaryId: string;
      accounts: Record<string, { email: string; userId: string; spaceId: string }>;
    })
  : null!;
const artifacts =
  process.env.KOALA_CHATS_SCREENSHOTS ?? join(dirname(fixturePath ?? "."), "screenshots");
const designs = process.env.KOALA_CHATS_DESIGNS ? readdirSync(process.env.KOALA_CHATS_DESIGNS) : [];
async function session(browser: Browser, person: string, width: number, dark = false) {
  const context = await browser.newContext({
    viewport: { width, height: width === 393 ? 852 : 860 },
    locale: "it-IT",
    hasTouch: true,
    colorScheme: dark ? "dark" : "light",
    baseURL: fixture.origin,
  });
  const page = await context.newPage();
  const response = await page.request.post("/api/auth/sign-in/email", {
    headers: { origin: fixture.origin },
    data: { email: fixture.accounts[person]!.email, password: fixture.password },
  });
  expect(response.status()).toBe(200);
  await context.addInitScript(
    ({ spaceId }) => {
      localStorage.setItem("rakazo:space-id", spaceId);
      localStorage.setItem("rakazo.uiLocale", "it");
    },
    { spaceId: person === "X" ? fixture.accounts.X!.spaceId : fixture.spaceId },
  );
  return { page, context };
}
async function service<T>(
  page: Page,
  route: string,
  input: unknown = {},
  spaceId = fixture.spaceId,
): Promise<T> {
  const response = await page.request.post(`/rpc/${route}`, {
    headers: { "x-rakazo-space-id": spaceId },
    data: { json: input },
  });
  expect(response.status(), `${route}: ${await response.text()}`).toBe(200);
  return (await response.json()).json as T;
}
async function capture(page: Page, ids: number[], width: number, dark = false) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const folder = `${artifacts}/variants/${width}-${dark ? "dark" : "light"}`;
  mkdirSync(folder, { recursive: true });
  for (const id of ids) {
    const name =
      designs.find(
        (file) => file.startsWith(`${String(id).padStart(2, "0")}-`) && file.endsWith(".png"),
      ) ?? `${String(id).padStart(2, "0")}-chat.png`;
    await page.screenshot({ animations: "disabled", path: `${folder}/vero-${name}` });
    if (name.includes("largo") === (width === 1280) && name.includes("scuro") === dark)
      await page.screenshot({ animations: "disabled", path: `${artifacts}/vero-${name}` });
  }
}
async function open(page: Page, threadId = fixture.chat, botId = fixture.bots.Legale!) {
  await page.goto(`/app/${botId}?chat=${threadId}`);
  await expect(page.locator("[data-koala-chat-title]")).toBeVisible();
}
async function sheet(page: Page, owner = true) {
  await page
    .getByRole("button", { name: owner ? "Condividi la chat" : "Chi legge la chat", exact: true })
    .click();
}
/** Measure actual targets, including the shared phone stylesheet's invisible tap area. */
async function touchTargets(page: Page, selector: string, width: number) {
  const sizes = await page.locator(selector).evaluateAll((elements) =>
    elements
      .filter((element) => element.getClientRects().length > 0)
      .map((element) => {
        const rect = element.getBoundingClientRect();
        const before = getComputedStyle(element, "::before");
        const extendsTarget = before.content !== "none" && before.content !== "normal";
        return {
          name: element.getAttribute("aria-label") || element.textContent,
          width: Math.max(rect.width, extendsTarget ? Number.parseFloat(before.width) || 0 : 0),
          height: Math.max(rect.height, extendsTarget ? Number.parseFloat(before.height) || 0 : 0),
        };
      }),
  );
  expect(sizes.length).toBeGreaterThan(0);
  if (width === 393)
    for (const size of sizes) {
      expect(size.width, `${size.name}: width`).toBeGreaterThanOrEqual(44);
      expect(size.height, `${size.name}: height`).toBeGreaterThanOrEqual(44);
    }
}
async function resetSharing(page: Page, threadId = fixture.chat) {
  const view = await service<KoalaChatSharing>(page, "koalaChats/sharing", { threadId });
  await service(page, "koalaChats/setSharing", {
    threadId,
    version: view.chat.version,
    recipients: [],
  });
}
async function share(
  page: Page,
  threadId: string,
  recipients: Array<{ kind: "user" | "team"; id: string }>,
  readdUserIds: string[] = [],
) {
  const view = await service<KoalaChatSharing>(page, "koalaChats/sharing", { threadId });
  const input = { threadId, version: view.chat.version, recipients, readdUserIds };
  const result = await service<KoalaChatShareResult>(page, "koalaChats/setSharing", input);
  if (!result.saved)
    await service(page, "koalaChats/setSharing", { ...input, warningToken: result.warningToken });
}
for (const width of [393, 1280]) {
  test(`merged company menu and people-first mentions ${width}`, async ({ browser }) => {
    const m = await session(browser, "M", width);
    try {
      await m.page.route("**/rpc/spaces/members/list", (route) =>
        route.fulfill({ status: 500, contentType: "application/json", body: "{}" }),
      );
      await open(m.page);
      const composer = m.page.locator('textarea[name="chat-message"]');
      await composer.fill("@");
      const retry = m.page.getByTestId("mention-people-failed");
      await expect(retry).toBeVisible({ timeout: 15000 });
      await expect(retry).toContainText("Riprova");
      await m.page.unroute("**/rpc/spaces/members/list");
      await retry.click();
      const list = m.page.locator("[data-person-mention-list]");
      await expect(list.locator("[data-mention-heading]").first()).toHaveText("Persone");
      await expect(list.getByRole("option").first()).toContainText("Persona");
      await expect(list.locator("[data-mention-heading]").last()).toHaveText(/Agenti/);
      await m.page.screenshot({ path: `${artifacts}/unione-mentions-${width}.png` });
      await composer.fill("");
      if (width === 393) await m.page.getByRole("button", { name: "Apri navigazione" }).click();
      await m.page.getByTestId("user-menu-trigger").click();
      await expect(m.page.getByTestId("koala-company-menu-item")).toBeVisible();
      await m.page.getByTestId("koala-company-menu-item").click();
      await expect(m.page.getByTestId("koala-access-company")).toBeVisible();
      await m.page.screenshot({ path: `${artifacts}/unione-company-${width}.png` });
    } finally {
      await m.context.close();
    }
  });
  test(`agent activity has a fixed audience ${width}`, async ({ browser }) => {
    const m = await session(browser, "M", width),
      l = await session(browser, "L", width);
    try {
      await open(m.page, fixture.primary);
      await expect(m.page.locator("[data-koala-chat-title]")).toHaveText("Attività dell’agente");
      await expect(
        m.page.getByText("Controllo pianificato completato.", { exact: true }),
      ).toBeVisible();
      await expect(
        m.page.getByRole("button", { name: "Condividi la chat", exact: true }),
      ).toHaveCount(0);
      await expect(
        m.page.getByRole("button", { name: "Chi legge la chat", exact: true }),
      ).toHaveCount(0);
      const chats = await service<{ chats: Array<{ threadId: string }> }>(
        l.page,
        "koalaChats/list",
        {
          botId: fixture.bots.Legale,
        },
      );
      expect(chats.chats.some((chat) => chat.threadId === fixture.primary)).toBe(false);
    } finally {
      await m.context.close();
      await l.context.close();
    }
  });
  test(`private, shared, leave and immediate removal in two sessions ${width}`, async ({
    browser,
  }) => {
    const m = await session(browser, "M", width),
      l = await session(browser, "L", width);
    try {
      await resetSharing(m.page);
      await open(m.page);
      await expect(m.page.getByText("Contratto fornitore", { exact: true }).last()).toBeVisible();
      await capture(m.page, [9, 35, 48], width);
      if (width === 393) await m.page.getByRole("button", { name: "Apri navigazione" }).click();
      await expect(
        m.page.locator(`[data-koala-agent-chats="${fixture.bots.Legale}"]`),
      ).toBeVisible();
      await capture(m.page, [33], width);
      await touchTargets(m.page, "[data-koala-agent-chats] button", width);
      const rename = m.page.locator("[data-koala-chat-row] > [data-koala-touch]").first();
      if (width === 1280) expect((await rename.boundingBox())!.width).toBeLessThan(44);
      await open(m.page);
      await sheet(m.page);
      await capture(m.page, [37], width);
      await touchTargets(m.page, '[role="dialog"] button', width);
      await m.page.getByRole("button", { name: "Aggiungi team o persone", exact: true }).click();
      await expect(m.page.getByText("Non vedono Legale")).toBeVisible();
      await capture(m.page, [39, 51], width);
      await m.page
        .getByText("Commerciale", { exact: true })
        .locator("..")
        .getByRole("checkbox")
        .check();
      await m.page
        .getByText("Luca Ferri", { exact: true })
        .locator("..")
        .getByRole("checkbox")
        .check();
      await m.page.getByRole("button", { name: "Fatto", exact: true }).click();
      await capture(m.page, [38, 50], width);
      await touchTargets(m.page, '[role="dialog"] button', width);
      await l.page.goto(`/app/${fixture.bots.Legale}`);
      await expect(l.page.locator("[data-koala-chat-title]")).toBeVisible();
      await m.page.getByRole("button", { name: "Salva", exact: true }).click();
      await expect(
        m.page.getByText("Questa chat ha risposte fatte con cose che gli altri non hanno"),
      ).toBeVisible();
      await capture(m.page, [40, 52], width);
      await m.page.getByRole("button", { name: "Condividi lo stesso" }).click();
      await expect(
        m.page.getByRole("button", { name: "Condividi la chat", exact: true }),
      ).toBeVisible();
      await capture(m.page, [36], width);
      await expect(
        l.page.getByText("Marta Bianchi ha condiviso con te una chat con Legale"),
      ).toBeVisible();
      if (width === 393) await l.page.getByRole("button", { name: "Apri navigazione" }).click();
      await capture(l.page, [42, 53], width);
      await open(l.page);
      await expect(
        l.page.getByText("Scrivi con il tuo accesso a Legale: Bozze senza invio."),
      ).toBeVisible();
      await expect(l.page.getByText(/Ho controllato il contratto inventato/)).toBeVisible();
      await capture(l.page, [43, 54], width);
      for (const [person, page] of [
        ["L", l.page],
        ["M", m.page],
      ] as const) {
        const text = `Prova inventata ${person} ${width}: prepara il messaggio per il fornitore`;
        const sent = page.waitForResponse(
          (response) =>
            response.url().endsWith("/rpc/threads/send") && response.request().method() === "POST",
        );
        await page.locator('textarea[name="chat-message"]').fill(text);
        await page.getByRole("button", { name: "Invia", exact: true }).click();
        expect((await sent).status()).toBe(200);
        await expect(page.getByText(text, { exact: true })).toBeVisible();
      }
      await sheet(l.page, false);
      await capture(l.page, [44], width);
      await touchTargets(l.page, '[role="dialog"] button', width);
      await l.page.getByRole("button", { name: "Esci dalla chat", exact: true }).click();
      await capture(l.page, [64], width);
      await l.page.getByRole("button", { name: "Esci", exact: true }).click();
      await sheet(m.page);
      await expect(m.page.getByText("Ha lasciato la chat")).toBeVisible();
      await capture(m.page, [65], width);
      await m.page.getByRole("button", { name: "Annulla", exact: true }).click();
      await share(
        m.page,
        fixture.chat,
        [
          { kind: "team", id: fixture.teams.sales },
          { kind: "user", id: fixture.accounts.L!.userId },
        ],
        [fixture.accounts.L!.userId],
      );
      await open(l.page);
      await sheet(m.page);
      await m.page.getByRole("button", { name: "Rimuovi Luca Ferri", exact: true }).click();
      await capture(m.page, [41], width);
      await m.page.getByRole("button", { name: "Rimuovi", exact: true }).click();
      await m.page.getByRole("button", { name: "Salva", exact: true }).click();
      await expect(l.page.getByText("Non vedi più questa chat", { exact: true })).toBeVisible({
        timeout: 5000,
      });
      await expect(l.page.getByText(/Ho controllato il contratto inventato/)).toHaveCount(0);
      await capture(l.page, [45, 55], width);
      await resetSharing(m.page);
    } finally {
      await m.context.close();
      await l.context.close();
    }
  });
  test(`empty, private audit, single person and read-only states ${width}`, async ({ browser }) => {
    const m = await session(browser, "M", width),
      t = await session(browser, "T", width),
      x = await session(browser, "X", width),
      n = await session(browser, "N", width);
    try {
      const fresh = await service<{ threadId: string }>(m.page, "koalaChats/create", {
        botId: fixture.bots.Acquisti,
        clientNonce: crypto.randomUUID(),
      });
      await open(m.page, fresh.threadId, fixture.bots.Acquisti);
      await expect(m.page.locator("[data-koala-empty-chat]")).toBeVisible();
      await capture(m.page, [34, 49], width);
      if (width === 393) await m.page.getByRole("button", { name: "Apri navigazione" }).click();
      await capture(m.page, [46], width);
      await resetSharing(m.page);
      await open(t.page);
      await open(m.page);
      await expect(
        m.page.getByText(/Elena Fontana, titolare, ha aperto questa chat/),
      ).toBeVisible();
      await capture(m.page, [61], width);
      await t.page.goto(`/app/${fixture.bots.Legale}?settings=space&space=${fixture.spaceId}`);
      const settings = t.page.getByTestId("user-settings");
      await expect(settings.getByTestId("koala-access-company")).toBeVisible();
      await settings.getByRole("tab", { name: "Team", exact: true }).click();
      await settings.getByRole("button", { name: "Apri Commerciale", exact: true }).click();
      await settings.getByRole("button", { name: "Rimuovi Giulia Conti", exact: true }).click();
      await expect(
        t.page.getByRole("button", { name: "Togli dal team", exact: true }),
      ).toBeEnabled();
      await expect(t.page.getByText(/Le chat che ha aperto con loro restano sue/)).toBeVisible();
      await capture(t.page, [62], width);
      await t.page.getByRole("button", { name: "Annulla", exact: true }).click();
      await n.page.goto("/app");
      await expect(n.page.getByText("Nessun agente per ora")).toBeVisible();
      await capture(n.page, [56], width);
      if (width === 393) await n.page.getByRole("button", { name: "Apri navigazione" }).click();
      await capture(n.page, [47], width);
      const solo = await service<{ threadId: string }>(
        x.page,
        "koalaChats/create",
        { botId: fixture.single, clientNonce: crypto.randomUUID() },
        fixture.accounts.X!.spaceId,
      );
      await open(x.page, solo.threadId, fixture.single);
      await expect(x.page.getByRole("button", { name: "Condividi la chat" })).toHaveCount(0);
      await service(t.page, "koalaAccess/grantSet", {
        botId: fixture.bots.Legale,
        recipient: "user",
        userId: fixture.accounts.M!.userId,
        level: "hidden",
      });
      await expect(m.page.getByText(/Non usi più Legale/)).toBeVisible({ timeout: 5000 });
      await capture(m.page, [63], width);
      await service(t.page, "koalaAccess/grantSet", {
        botId: fixture.bots.Legale,
        recipient: "user",
        userId: fixture.accounts.M!.userId,
        level: "full",
      });
    } finally {
      await m.context.close();
      await t.context.close();
      await x.context.close();
      await n.context.close();
    }
  });
  test(`dark chat list and sharing ${width}`, async ({ browser }) => {
    const m = await session(browser, "M", width, true);
    try {
      await open(m.page);
      if (width === 393) await m.page.getByRole("button", { name: "Apri navigazione" }).click();
      await capture(m.page, [57], width, true);
      await open(m.page);
      await sheet(m.page);
      await capture(m.page, [58, 59], width, true);
    } finally {
      await m.context.close();
    }
  });
}
