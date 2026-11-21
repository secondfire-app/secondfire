import { isKoalaJohnnyName } from "@rakazo/contracts";
import type { ComposerMention } from "@rakazo/core";

/**
 * Koala fork, collaudo 21/11/2026 (point 1): the people of «@» come in the space's join order,
 * so Johnny stood after the owner. While the installation has Johnny on, the person called Johnny
 * (the same word that opens his case) moves before every other person; agents, groups and the
 * other people keep their order. Off, or with nobody called Johnny, the list is returned as is.
 */
export function koalaJohnnyFirst(
  options: ComposerMention[],
  johnnyEnabled: boolean,
): ComposerMention[] {
  if (!johnnyEnabled) return options;
  const johnny = options.find((option) => option.kind === "user" && isKoalaJohnnyName(option.name));
  if (!johnny) return options;
  const rest = options.filter((option) => option !== johnny);
  const firstPerson = rest.findIndex((option) => option.kind === "user");
  return firstPerson < 0
    ? [...rest, johnny]
    : [...rest.slice(0, firstPerson), johnny, ...rest.slice(firstPerson)];
}
