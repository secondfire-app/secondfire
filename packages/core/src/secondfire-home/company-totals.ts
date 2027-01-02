import type { CompanyTotalsPage, CompanyTotalsQuery, SpaceTotals } from "@secondfire/contracts";

type CompanyActivity = Omit<SpaceTotals, "spaceId" | "name" | "preview"> & {
  day: string;
  spaces: SpaceTotals[];
};

/** A partial company total looks like a real one. Wait for every authorized Space, and
 * discard the result on a change of access or when a read crosses local midnight. */
export async function companyActivity(
  read: (cursor: CompanyTotalsQuery["cursor"]) => Promise<CompanyTotalsPage | null>,
): Promise<CompanyActivity | null> {
  const first = await read(undefined);
  if (!first?.spaces.length || first.people == null) return null;
  const summary: CompanyActivity = {
    day: first.day,
    people: first.people,
    bots: 0,
    working: 0,
    today: 0,
    automations: Array(14).fill(0),
    spaces: [],
  };
  const seen = new Set<string>();
  let page = first;
  for (;;) {
    for (const space of page.spaces) {
      if (seen.has(space.spaceId)) return null;
      seen.add(space.spaceId);
      summary.spaces.push(space);
      summary.bots += space.bots;
      summary.working += space.working;
      summary.today += space.today;
      summary.automations = summary.automations.map((n, i) => n + space.automations[i]!);
    }
    if (!page.next) return summary;
    const next = await read(page.next);
    if (!next?.spaces.length || next.day !== first.day) return null;
    page = next;
  }
}
