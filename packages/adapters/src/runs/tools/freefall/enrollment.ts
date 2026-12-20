import {
  FREEFALL_DESKTOP_SITE,
  FreefallDesktopCompany,
  FreefallTargetSchema,
} from "@rakazo/contracts";
import { z } from "zod";

const Enrollment = FreefallTargetSchema.pick({ site: true, company: true })
  .extend({
    spaceId: z.string().min(1),
    userId: z.string().min(1),
    botId: z.string().min(1),
    deviceId: z.string().min(1).max(64).optional(),
  })
  .refine(
    (value) =>
      !value.deviceId ||
      (value.site === FREEFALL_DESKTOP_SITE &&
        FreefallDesktopCompany.safeParse(value.company).success),
  );

// Dedicated lab bots have one operator and one application each. Configuration is a boundary,
// never permission to act. A second company at the same origin needs a different bot.
export function enrollment(
  owner: { spaceId: string; userId: string; botId: string },
  site?: string,
  setting = process.env.SECONDFIRE_FREEFALL_TARGETS,
) {
  if (!setting) return;
  try {
    const rows = z.array(Enrollment).max(256).parse(JSON.parse(setting));
    const matches = rows.filter(
      (entry) => entry.spaceId === owner.spaceId && entry.botId === owner.botId,
    );
    if (!matches.length)
      return rows.some((entry) => !entry.deviceId && entry.site === site) ? false : undefined;
    if (matches.length !== 1 || matches[0]!.userId !== owner.userId) return false;
    return matches[0]!;
  } catch {
    return false;
  }
}
