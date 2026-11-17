import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import type { Browser, Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

const fixturePath = process.env.KOALA_ACCESS_FIXTURE;
test.skip(!fixturePath, "Requires the isolated Koala access service and invented fixture");
const fixture = fixturePath
  ? (JSON.parse(readFileSync(fixturePath, "utf8")) as {
      origin: string;
      spaceId: string;
      accounts: Record<string, { email: string; userId: string; spaceId: string }>;
      bots: Record<string, string>;
      teams: Record<string, string>;
      presets: Record<string, string>;
      draftThreadId: string;
      single: string;
      password: string;
    })
  : null!;
const artifacts =
  process.env.KOALA_ACCESS_ARTIFACTS ??
  "/Users/matteolavoro/orca/artifacts/koala-manager/accessi-tappa1-20261116";
async function session(browser: Browser, person: string, width = 393, dark = false) {
  const context = await browser.newContext({
    viewport: { width, height: width === 393 ? 852 : 860 },
    locale: "it-IT",
    colorScheme: dark ? "dark" : "light",
    // A phone has no hover: the chat frames and the draft card take their touch widths.
    ...(width === 393 ? { hasTouch: true, isMobile: true } : {}),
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
  return { context, page };
}
async function openAgent(page: Page, botId = fixture.bots.Legale!, threadId?: string) {
  await page.goto(`/app/${botId}${threadId ? `?chat=${threadId}` : ""}`);
  await expect(page.getByTestId("bot-settings-trigger")).toBeVisible();
  await expect(async () => {
    if (!(await page.getByTestId("bot-settings").isVisible())) {
      // The capsule with the agent's name opens a menu; the panel is its last row.
      const row = page.locator('[data-koala-menu-action="panel"]');
      if (!(await row.isVisible()))
        await page.getByTestId("bot-settings-trigger").click({ timeout: 1000 });
      await row.click({ timeout: 1000 });
    }
    await expect(page.getByTestId("bot-settings")).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10000 });
  // Second look: the panel is the agent's card, for who manages the agent and for a member
  // alike; an inner view has a key back to the card's home.
  const card = page.locator("[data-koala-card-view]").first();
  await expect(card).toBeVisible();
  if ((await card.getAttribute("data-koala-card-view")) === "inner")
    await page.locator("[data-koala-card-back]").click();
  await expect(page.locator('[data-koala-card-view="home"]')).toBeVisible();
}

const designs = fixturePath
  ? readdirSync(
      process.env.KOALA_ACCESS_DESIGNS ??
        "/Users/matteolavoro/ArtCraft-Progetti/koala-manager/accessi-20261116/consegna",
    )
  : [];
async function capture(page: Page, ids: number[], width: number, dark: boolean) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const variant = `${artifacts}/variants/${width}-${dark ? "dark" : "light"}`;
  mkdirSync(variant, { recursive: true });
  for (const id of ids) {
    const name = designs.find(
      (file) => file.startsWith(`${String(id).padStart(2, "0")}-`) && file.endsWith(".png"),
    )!;
    await page.screenshot({ animations: "disabled", path: `${variant}/vero-${name}` });
    if (name.includes("largo") === (width === 1280) && name.includes("scuro") === dark)
      await page.screenshot({ animations: "disabled", path: `${artifacts}/vero-${name}` });
  }
}
/** A state the design has no numbered image for: section E of the review and the two short ways. */
async function extra(page: Page, name: string, width: number, dark: boolean) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const variant = `${artifacts}/variants/${width}-${dark ? "dark" : "light"}`;
  mkdirSync(variant, { recursive: true });
  const file = `vero-extra-${name}-${width}.png`;
  await page.screenshot({ animations: "disabled", path: `${variant}/${file}` });
  if (!dark) await page.screenshot({ animations: "disabled", path: `${artifacts}/${file}` });
}
async function settings(page: Page, person = "T") {
  const space = person === "X" ? fixture.accounts.X!.spaceId : fixture.spaceId;
  const botId = person === "X" ? fixture.single : fixture.bots.Legale;
  // Resolve the shell's initial company navigation before opening its existing settings link.
  await page.goto(`/app/${botId}`);
  await expect(page.getByTestId("bot-settings-trigger")).toBeVisible();
  await page.goto(`/app/${botId}?settings=space&space=${space}`);
  await expect(page.getByTestId("user-settings")).toBeVisible();
  return page.getByTestId("user-settings");
}
async function accessList(page: Page, botId = fixture.bots.Legale!) {
  await openAgent(page, botId);
  await page.getByRole("button", { name: "Chi può usarlo" }).click();
  await expect(page.getByRole("button", { name: "Aggiungi team o persona" })).toBeVisible();
}
for (const width of [393, 1280])
  for (const dark of [false, true]) {
    const variant = `${width} ${dark ? "dark" : "light"}`;
    test(`company screens ${variant}`, async ({ browser }) => {
      const { context, page } = await session(browser, "T", width, dark);
      try {
        const panel = await settings(page);
        await expect(panel.getByTestId("koala-access-company")).toBeVisible();
        await capture(page, [5], width, dark);
        // Section E, 20: the viewer's own row says «tu» and the owner has no role command.
        const own = panel.getByText("Marta Bianchi", { exact: true });
        await own.scrollIntoViewIfNeeded();
        await expect(panel.getByText("tu", { exact: true })).toBeVisible();
        await expect(
          panel.getByRole("button", { name: "Cambia ruolo di Marta Bianchi" }),
        ).toHaveCount(0);
        await extra(page, "20-persone-tu-e-titolare", width, dark);
        // The owner's short way: one tap opens the role window already on «Amministratore».
        const promote = panel.getByRole("button", {
          name: "Rendi amministratore Jack Miller",
        });
        if (width === 393) {
          // The phone refinement keeps one role command in each row, without a second shield.
          await expect(promote).toBeHidden();
          await panel.getByRole("button", { name: "Cambia ruolo di Jack Miller" }).click();
          await page.getByRole("radio", { name: /^Amministratore/ }).check();
        } else {
          await promote.click();
        }
        await expect(page.getByRole("radio", { name: /^Amministratore/ })).toBeChecked();
        await expect(page.getByRole("button", { name: "Salva", exact: true })).toBeEnabled();
        await extra(page, "rendi-amministratore", width, dark);
        await page.getByRole("button", { name: "Annulla", exact: true }).click();
        await panel.getByRole("button", { name: "Cambia ruolo di Jack Miller" }).click();
        await page.getByRole("radio", { name: /Responsabile di team/ }).check();
        await capture(page, [6, 23], width, dark);
        await page.getByRole("button", { name: "Annulla", exact: true }).click();
        await panel.getByRole("tab", { name: "Team", exact: true }).click();
        await expect(panel.getByRole("button", { name: "Apri Magazzino" })).toBeVisible();
        await capture(page, [1, 21], width, dark);
        await panel.getByRole("button", { name: "Apri Magazzino" }).click();
        await expect(panel.getByText("Accesso del team", { exact: true }).first()).toBeVisible();
        await capture(page, [2, 22], width, dark);
        await panel.getByRole("button", { name: "Aggiungi persone", exact: true }).click();
        await capture(page, [3], width, dark);
        // Section E, 21: a choice made lights the button.
        await page.getByRole("checkbox", { name: /Jack Miller/ }).check();
        await expect(page.getByRole("button", { name: "Aggiungi", exact: true })).toBeEnabled();
        await extra(page, "21-team-aggiungi-scelta", width, dark);
        await page.getByRole("button", { name: "Annulla", exact: true }).click();
        // Paolo Greco is only in Magazzino: he really loses the two agents given to it.
        await panel.getByRole("button", { name: "Rimuovi Paolo Greco", exact: true }).click();
        await expect(page.getByRole("button", { name: "Togli dal team" })).toBeEnabled();
        // The resolver returns a set of agents without a guaranteed display order.
        await expect(page.getByTestId("koala-access-removal-effect")).toHaveText(
          /^Paolo Greco non userà più gli agenti dati a Magazzino: (Acquisti e Assistenza|Assistenza e Acquisti)\.$/,
        );
        await expect(
          page.getByText("Le chat che ha aperto con loro restano sue da leggere, senza scrivere.", {
            exact: true,
          }),
        ).toBeVisible();
        await capture(page, [4], width, dark);
        await page.getByRole("button", { name: "Annulla", exact: true }).click();
        // Giulia Conti is also in Commerciale, which has the same agents: she loses none.
        await panel.getByRole("button", { name: "Rimuovi Giulia Conti", exact: true }).click();
        await expect(page.getByTestId("koala-access-removal-effect")).toHaveText(
          "Giulia Conti non perde nessun agente.",
        );
        await extra(page, "04-team-togli-senza-perdite", width, dark);
        await page.getByRole("button", { name: "Annulla", exact: true }).click();
        await panel.getByRole("tab", { name: "Riservatezza", exact: true }).click();
        await expect(
          panel.getByText("Chi può leggere le chat private?", { exact: true }),
        ).toBeVisible();
        await capture(page, [7, 24], width, dark);
        // Section E, 23: the Save command stays in view on a phone.
        await expect(panel.getByRole("button", { name: "Salva", exact: true })).toBeInViewport();
      } finally {
        await context.close();
      }
    });
    test(`agent management screens ${variant}`, async ({ browser }) => {
      const { context, page } = await session(browser, "A", width, dark);
      try {
        await openAgent(page);
        await expect(page.getByRole("button", { name: "Chi può usarlo" })).toBeVisible();
        await capture(page, [10], width, dark);
        // Second look: «Chi può usarlo» is the first row of the card's home and nowhere else.
        // The card's rows open the panel's views; an inner view («Pagine») has a key back.
        await page.locator('[data-koala-card-row="pages"]').click();
        await expect(page.getByTestId("koala-access-entry-bar")).toBeHidden();
        await extra(page, "pillola-altra-scheda", width, dark);
        await page.locator("[data-koala-card-back]").click();
        await page.getByRole("button", { name: "Chi può usarlo" }).click();
        await expect(page.getByTestId("koala-access-agent")).toBeVisible();
        await page.getByRole("button", { name: "Indietro", exact: true }).click();
        await page.getByRole("button", { name: "Chi può usarlo" }).click();
        await expect(page.getByRole("button", { name: "Accesso di Jack Miller" })).toBeVisible();
        await capture(page, [11, 25, 30, 32], width, dark);
        await page.getByRole("button", { name: "Accesso di Jack Miller" }).click();
        await expect(
          page.getByRole("button", { name: "Modifica Bozze senza invio" }),
        ).toBeVisible();
        await capture(page, [12, 26], width, dark);
        // The saved boundaries, untouched: the same facts the row of 12 and the card of 17 describe.
        await page.getByRole("button", { name: "Modifica Bozze senza invio" }).click();
        await expect(page.getByRole("radio", { name: /^Anche agire/ })).toBeChecked();
        await expect(
          page.getByRole("checkbox", { name: "Modificare file", exact: true }),
        ).toBeChecked();
        await capture(page, [13, 27, 31], width, dark);
        await page.getByRole("checkbox", { name: "Memoria", exact: true }).check();
        await page.getByRole("button", { name: "Applica", exact: true }).click();
        await expect(
          page.getByRole("button", { name: "Cambia ovunque", exact: true }),
        ).toBeVisible();
        await capture(page, [14], width, dark);
        await accessList(page);
        await page.getByRole("button", { name: "Aggiungi team o persona", exact: true }).click();
        await expect(page.getByRole("textbox", { name: "Cerca team e persone" })).toBeVisible();
        await capture(page, [15], width, dark);
        // Section E, 21 and 22: several teams and people chosen together.
        await page.getByRole("checkbox", { name: /^Officina/ }).check();
        await page.getByRole("checkbox", { name: /Luca Ferrari/ }).check();
        await expect(page.getByRole("button", { name: "Avanti", exact: true })).toBeEnabled();
        await extra(page, "21-agente-aggiungi-scelta", width, dark);
        await accessList(page, fixture.bots["Nuovo agente"]!);
        await expect(page.getByText(/Per ora lo vedono solo titolare/)).toBeVisible();
        await capture(page, [60], width, dark);
      } finally {
        await context.close();
      }
    });
    test(`limited member screens ${variant}`, async ({ browser }) => {
      const { context, page } = await session(browser, "B", width, dark);
      try {
        await page.goto(`/app/${fixture.bots.Legale}?chat=${fixture.draftThreadId}`);
        await expect(page.getByTestId("koala-email-draft")).toBeVisible();
        await expect(page.getByText("Legale non invia email per te.")).toBeVisible();
        await capture(page, [16], width, dark);
        await page.getByRole("button", { name: "Che cosa fa per me", exact: true }).click();
        // The card opens on what the agent does for the member; its home lists only the rows
        // the member's access allows.
        await expect(page.getByText("Accesso limitato", { exact: true })).toBeVisible();
        await capture(page, [17], width, dark);
        await page.locator("[data-koala-card-back]").click();
        await expect(page.locator('[data-koala-card-row="access"]')).toBeVisible();
        await expect(page.locator('[data-koala-card-row="instructions"]')).toHaveCount(0);
        await expect(page.locator('[data-koala-card-row="shared-memory"]')).toHaveCount(0);
        await capture(page, [28], width, dark);
        await page.getByRole("button", { name: "Chiudi pannello", exact: true }).click();
        if (width === 393) await page.getByRole("button", { name: "Apri navigazione" }).click();
        await page.getByTestId("create-menu-trigger").click();
        await expect(page.getByTestId("koala-access-create-explanation")).toBeVisible();
        await expect(page.getByTestId("create-new-bot")).toHaveCount(0);
        await capture(page, [18, 29], width, dark);
        const panel = await settings(page, "B");
        await panel.getByRole("tab", { name: "Riservatezza", exact: true }).click();
        await expect(panel.getByRole("radio")).toHaveCount(0);
        await expect(panel.getByText(/Marta Bianchi/).first()).toBeVisible();
        await capture(page, [8], width, dark);
      } finally {
        await context.close();
      }
    });
    test(`single-person screens ${variant}`, async ({ browser }) => {
      const { context, page } = await session(browser, "X", width, dark);
      try {
        const panel = await settings(page, "X");
        await expect(panel.getByTestId("space-settings")).toBeVisible();
        await expect(panel.getByTestId("koala-access-company")).toHaveCount(0);
        await capture(page, [19], width, dark);
        await openAgent(page, fixture.single);
        await expect(page.getByTestId("bot-profile-header")).toBeVisible();
        await expect(page.getByRole("button", { name: "Chi può usarlo" })).toHaveCount(0);
        await capture(page, [20], width, dark);
      } finally {
        await context.close();
      }
    });
  }

async function service<T>(page: Page, route: string, input: unknown = {}): Promise<T> {
  const response = await page.request.post(`/rpc/${route}`, {
    headers: { "x-rakazo-space-id": fixture.spaceId },
    data: { json: input },
  });
  expect(response.status(), `${route}: ${await response.text()}`).toBe(200);
  return (await response.json()).json as T;
}
for (const width of [393, 1280]) {
  test(`live access changes across administrator and leader sessions ${width}`, async ({
    browser,
  }) => {
    const admin = await session(browser, "A", width);
    const leader = await session(browser, "R", width);
    const owner = await session(browser, "T", width);
    const userId = fixture.accounts.R!.userId;
    const boundaries = {
      mode: "respond",
      email: false,
      files: false,
      computer: false,
      instructions: false,
      memory: false,
      activity: true,
    };
    try {
      const bot = await service<{ id: string }>(admin.page, "bots/create", {
        name: `Prova revoca ${width}`,
      });
      const team = await service<{ id: string }>(admin.page, "koalaAccess/teamSave", {
        name: `Team prova ${width}`,
      });
      await service(admin.page, "koalaAccess/teamLeader", { teamId: team.id, userId });
      await service(admin.page, "koalaAccess/grantSet", {
        botId: bot.id,
        recipient: "team",
        teamId: team.id,
        level: "limited",
        ownBoundaries: boundaries,
      });
      // Revocation removes a received chat; a chat opened by the leader would remain read-only.
      const shared = await service<{ threadId: string }>(admin.page, "koalaChats/create", {
        botId: bot.id,
        clientNonce: `access-live-${width}`,
      });
      await service(admin.page, "koalaChats/setSharing", {
        threadId: shared.threadId,
        version: 0,
        recipients: [{ kind: "user", id: userId }],
        readdUserIds: [],
        preview: false,
      });
      await openAgent(leader.page, bot.id, shared.threadId);
      await expect(leader.page.getByText("Accesso limitato", { exact: true })).toBeVisible();
      await leader.page.locator('[data-koala-card-row="routines"]').click();
      const facetStarted = Date.now();
      await service(admin.page, "koalaAccess/grantSet", {
        botId: bot.id,
        recipient: "team",
        teamId: team.id,
        level: "limited",
        ownBoundaries: { ...boundaries, activity: false },
      });
      // The view is no longer allowed: the card is back at its home, without that row.
      await expect(leader.page.locator('[data-koala-card-row="access"]')).toBeVisible();
      await expect(leader.page.locator('[data-koala-card-row="routines"]')).toHaveCount(0);
      const facetMs = Date.now() - facetStarted;
      let streamClosed = false;
      let streamClosedAt = 0;
      leader.page.on("requestfinished", (request) => {
        if (request.url().includes("/threads/subscribe")) {
          streamClosed = true;
          streamClosedAt = Date.now();
        }
      });
      leader.page.on("requestfailed", (request) => {
        if (request.url().includes("/threads/subscribe")) {
          streamClosed = true;
          streamClosedAt = Date.now();
        }
      });
      const revokeStarted = Date.now();
      await service(admin.page, "koalaAccess/grantSet", {
        botId: bot.id,
        recipient: "user",
        userId,
        level: "hidden",
      });
      await expect.poll(() => streamClosed).toBe(true);
      console.info(
        "KOALA_ACCESS_LATENCY",
        JSON.stringify({ width, facetMs, streamCloseMs: streamClosedAt - revokeStarted }),
      );
      await expect(
        leader.page
          .getByTestId("bot-settings-trigger")
          .filter({ hasText: `Prova revoca ${width}` }),
      ).toHaveCount(0);
      await expect(leader.page.locator("[data-koala-chat-composer]")).toHaveCount(0);
      await expect(leader.page.getByTestId("bot-settings")).toHaveCount(0);
      const hidden = await leader.page.request.post("/rpc/bots/get", {
        headers: { "x-rakazo-space-id": fixture.spaceId },
        data: { json: { botId: bot.id } },
      });
      const absent = await leader.page.request.post("/rpc/bots/get", {
        headers: { "x-rakazo-space-id": fixture.spaceId },
        data: { json: { botId: "absent-invented-agent" } },
      });
      expect(hidden.status()).toBe(404);
      expect(await hidden.json()).toEqual(await absent.json());
      const grants = await service<{ grants: Array<{ id: string; userId: string | null }> }>(
        admin.page,
        "koalaAccess/agent",
        { botId: bot.id },
      );
      await service(admin.page, "koalaAccess/grantRemove", {
        botId: bot.id,
        id: grants.grants.find((grant) => grant.userId === userId)!.id,
      });
      await openAgent(leader.page, bot.id, shared.threadId);
      await service(admin.page, "koalaAccess/teamLeader", { teamId: team.id, userId: null });
      await service(admin.page, "koalaAccess/teamMember", {
        teamId: team.id,
        userId,
        present: false,
      });
      await expect(
        leader.page
          .getByTestId("bot-settings-trigger")
          .filter({ hasText: `Prova revoca ${width}` }),
      ).toHaveCount(0);
      await service(admin.page, "koalaAccess/teamMember", {
        teamId: team.id,
        userId,
        present: true,
      });
      await openAgent(leader.page, bot.id, shared.threadId);
      await service(admin.page, "koalaAccess/teamRemove", { teamId: team.id });
      await expect(
        leader.page
          .getByTestId("bot-settings-trigger")
          .filter({ hasText: `Prova revoca ${width}` }),
      ).toHaveCount(0);
      await service(admin.page, "koalaAccess/grantSet", {
        botId: bot.id,
        recipient: "user",
        userId: fixture.accounts.A!.userId,
        level: "full",
      });
      await openAgent(admin.page, bot.id);
      await expect(admin.page.getByRole("button", { name: "Chi può usarlo" })).toBeVisible();
      await service(owner.page, "koalaAccess/personRole", {
        userId: fixture.accounts.A!.userId,
        role: "member",
        teamIds: [],
      });
      await expect(admin.page.getByRole("button", { name: "Chi può usarlo" })).toHaveCount(0);
      await expect(admin.page.locator('[data-koala-card-row="instructions"]')).toBeVisible();
      const denied = await admin.page.request.post("/rpc/bots/update", {
        headers: { "x-rakazo-space-id": fixture.spaceId },
        data: { json: { botId: bot.id, name: "Forbidden edit" } },
      });
      expect(denied.status()).toBe(403);
    } finally {
      await service(owner.page, "koalaAccess/personRole", {
        userId: fixture.accounts.A!.userId,
        role: "companyAdmin",
        teamIds: [],
      });
      await Promise.all([admin.context.close(), leader.context.close(), owner.context.close()]);
    }
  });
}
