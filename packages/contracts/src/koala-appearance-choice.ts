import { BOT_COLOR_LIST } from "./bots/bot-avatar.js";
import type { KoalaAppearance } from "./koala-appearance.js";
import {
  convertKoalaAppearance,
  DEFAULT_KOALA_APPEARANCE,
  KOALA_EARS,
  KOALA_FURS,
  KOALA_NOSES,
  koalaAppearanceForColor,
  koalaColorId,
  koalaFurAllowsColor,
  koalaLookKey,
  readKoalaAppearance,
} from "./koala-appearance.js";

export interface KoalaRosterLook {
  koalaAppearance?: unknown;
  color?: string | null;
}

/**
 * A look for a new agent, or for «A sorpresa»: one nobody in the company wears yet while any is
 * left. Ear and nose pairs nobody has come first, then the pairs used least; light fur is
 * preferred, medium fur is what tells apart two agents with the same pair and color.
 * `random` returns a number in [0, 1). A `proposal` (the look a creation sheet showed) is kept
 * when it is still one of these looks, so the person gets the koala they saw.
 */
export function chooseKoalaAppearance(
  roster: readonly KoalaRosterLook[],
  color: string | null | undefined,
  random: () => number,
  proposal?: KoalaAppearance,
): KoalaAppearance {
  const worn = roster.flatMap((bot) => {
    const appearance = readKoalaAppearance(bot.koalaAppearance);
    return appearance ? [{ appearance, key: koalaLookKey(appearance, bot.color) }] : [];
  });
  const taken = new Set(worn.map((look) => look.key));
  const pairUses = (candidate: KoalaAppearance) =>
    worn.filter(
      (look) => look.appearance.ears === candidate.ears && look.appearance.nose === candidate.nose,
    ).length;
  const all = KOALA_EARS.flatMap((ears) =>
    KOALA_NOSES.flatMap((nose) =>
      KOALA_FURS.filter((fur) => koalaFurAllowsColor(fur, color)).map(
        (fur): KoalaAppearance => ({ ears, nose, fur }),
      ),
    ),
  );
  const free = all.filter((candidate) => !taken.has(koalaLookKey(candidate, color)));
  const pool = free.length > 0 ? free : all.filter((candidate) => candidate.fur === "chiaro");
  const fewest = Math.min(...pool.map(pairUses));
  const leastUsed = pool.filter((candidate) => pairUses(candidate) === fewest);
  const light = leastUsed.filter((candidate) => candidate.fur === "chiaro");
  const candidates = light.length > 0 ? light : leastUsed;
  const wanted = proposal && koalaAppearanceForColor(convertKoalaAppearance(proposal), color);
  const kept = candidates.find(
    (candidate) =>
      candidate.ears === wanted?.ears &&
      candidate.nose === wanted.nose &&
      candidate.fur === wanted.fur,
  );
  return kept ?? candidates[Math.floor(random() * candidates.length)] ?? DEFAULT_KOALA_APPEARANCE;
}

/**
 * What a creation sheet sends for the look: the one the person chose, which the server keeps;
 * or the one it only showed, which the server keeps if nobody in the company took it meanwhile.
 */
export function koalaCreationLook(
  appearance: KoalaAppearance | undefined,
  chosen: boolean,
): { koalaAppearance?: KoalaAppearance; koalaAppearanceProposal?: KoalaAppearance } {
  if (!appearance) return {};
  return chosen ? { koalaAppearance: appearance } : { koalaAppearanceProposal: appearance };
}

/**
 * «A sorpresa»: a color the company uses least, then a look nobody wears with it.
 * `random` returns a number in [0, 1).
 */
export function surpriseKoalaLook(
  roster: readonly KoalaRosterLook[],
  random: () => number,
): { color: string; koalaAppearance: KoalaAppearance } {
  const uses = BOT_COLOR_LIST.map(
    (option) => roster.filter((bot) => koalaColorId(bot.color) === option.id).length,
  );
  const fewest = Math.min(...uses);
  const colors = BOT_COLOR_LIST.filter((_, index) => uses[index] === fewest);
  const color = (colors[Math.floor(random() * colors.length)] ?? BOT_COLOR_LIST[0]!).hex;
  return { color, koalaAppearance: chooseKoalaAppearance(roster, color, random) };
}
