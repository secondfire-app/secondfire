import type { EffectState } from "../../assembly/run-context.js";

/** Actions of earlier attempts that this turn's transcript lists for the model, by effect id. */
const told = new WeakMap<EffectState, ReadonlySet<string>>();

export function toldActions(effects: EffectState): string[] | undefined {
  const ids = told.get(effects);
  return ids && [...ids];
}

/** Kept with the saved turn, so a pause for the person does not list the same actions again. */
export function rememberToldActions(effects: EffectState, ids: unknown): void {
  if (!Array.isArray(ids)) return;
  told.set(
    effects,
    new Set([
      ...(told.get(effects) ?? []),
      ...ids.filter((id): id is string => typeof id === "string"),
    ]),
  );
}
