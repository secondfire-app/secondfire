import { accountPreferencesChangesScope, runAsTenant } from "@secondfire/db";
import type { SecondfirePreferences } from "@secondfire/secondfire-brand/appearance";
import {
  readSecondfireAppearance,
  SecondfirePreferenceChange,
} from "@secondfire/secondfire-brand/appearance";
import type { Hono } from "hono";
import type { ChatDependencies } from "./chat/http.js";
import { chatPath, found, parseBody, pilotOriginAllowed } from "./chat/http.js";
import { isJohnnyAccount } from "./runtime.js";
import { currentWebAliasAccess } from "./web-alias-access.js";

export function mountPilotAppearance(app: Hono, deps: ChatDependencies) {
  app.on(["GET", "PUT"], `${chatPath}/appearance`, async (c) => {
    const webAlias = currentWebAliasAccess();
    if (!pilotOriginAllowed(c, webAlias ? webAlias.origin : deps.origin))
      return c.json({ error: "Origine non ammessa." }, 403);
    const user = await deps.sessionUser(c.req.raw);
    if (!user || isJohnnyAccount(user.id)) return c.json({ error: "Accedi per continuare." }, 401);
    const { prisma } = deps;
    const change =
      c.req.method === "PUT" ? await parseBody(c, SecondfirePreferenceChange) : undefined;
    const actor = webAlias
      ? await deps.sessionActor(c.req.raw)
      : change && "agentId" in change
        ? found((await deps.sessionActor(c.req.raw)) ?? undefined)
        : { userId: user.id, spaceId: "" };
    if (!actor) return c.json({ error: "Accedi per continuare." }, 401);

    const preferences = await runAsTenant(actor, async (): Promise<SecondfirePreferences> => {
      if (!change) {
        const [saved] = await prisma.$queryRaw<SecondfirePreferences[]>`
          SELECT theme, agents, chat_send AS "chatSend" FROM secondfire_appearance WHERE user_id = ${user.id}
        `;
        return saved ?? { theme: "system", agents: {}, chatSend: "queue" };
      }
      if ("theme" in change) {
        const [saved] = await prisma.$queryRaw<SecondfirePreferences[]>`
          INSERT INTO secondfire_appearance (user_id, theme) VALUES (${user.id}, ${change.theme})
          ON CONFLICT (user_id) DO UPDATE SET theme = EXCLUDED.theme
          RETURNING theme, agents, chat_send AS "chatSend"
        `;
        return found(saved);
      }
      if ("chatSend" in change) {
        const [saved] = await prisma.$queryRaw<SecondfirePreferences[]>`
          INSERT INTO secondfire_appearance (user_id, chat_send) VALUES (${user.id}, ${change.chatSend})
          ON CONFLICT (user_id) DO UPDATE SET chat_send = EXCLUDED.chat_send
          RETURNING theme, agents, chat_send AS "chatSend"
        `;
        return found(saved);
      }
      found(
        (await prisma.bot.findFirst({
          where: { id: change.agentId, spaceId: actor.spaceId, archivedAt: null },
          select: { id: true },
        })) ?? undefined,
      );
      const [saved] = await prisma.$queryRaw<SecondfirePreferences[]>`
        INSERT INTO secondfire_appearance (user_id, agents)
        VALUES (${user.id}, jsonb_build_object(${change.agentId}::text, ${JSON.stringify(change.appearance)}::jsonb))
        ON CONFLICT (user_id) DO UPDATE SET agents = secondfire_appearance.agents || EXCLUDED.agents
        RETURNING theme, agents, chat_send AS "chatSend"
      `;
      return found(saved);
    });
    if (change) {
      await deps.events?.publishSpaceChange?.(
        accountPreferencesChangesScope(user.id),
        "preferences",
      );
    }
    const agents = Object.entries(preferences.agents).flatMap(([id, value]) => {
      const appearance = readSecondfireAppearance(value);
      return appearance ? [[id, appearance] as const] : [];
    });
    return c.json({ ...preferences, agents: Object.fromEntries(agents) });
  });
}
