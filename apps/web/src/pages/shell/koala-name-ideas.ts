/**
 * Koala fork, nome dalla scheda (22/11/2026), asked by the owner: the names Koala proposes for an
 * agent. They are free in the whole space: the names already used come from the server, which
 * also counts the agents the person does not see. Until it has answered nothing is proposed.
 */
import { koalaNameIdeasPage } from "@rakazo/contracts";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { useSpaceQueries } from "../../lib/query/query";

/** The list names already used in the space; undefined until the server has answered. */
export function useKoalaTakenNames(): readonly string[] | undefined {
  const queries = useSpaceQueries();
  return useQuery(queries.koalaAgentNames.taken.queryOptions({ staleTime: 0 })).data?.names;
}

/** Reads the used names again, after an agent was made or renamed. */
export function useKoalaTakenNamesRefresh(): () => Promise<void> {
  const queries = useSpaceQueries();
  const client = useQueryClient();
  return () => client.invalidateQueries({ queryKey: queries.koalaAgentNames.key() });
}

/**
 * A few names to choose from, the same every time the same agent is drawn; `more` turns to
 * others («Altri nomi»). `extra` are names to keep out besides the server's.
 */
export function useKoalaNameIdeas(input: {
  seed: string;
  role?: string | null;
  count: number;
  extra?: readonly string[];
}) {
  const taken = useKoalaTakenNames();
  const [page, setPage] = useState(0);
  const { seed, count } = input;
  const role = input.role ?? "";
  const extra = (input.extra ?? []).join("\n");
  const names = useMemo(
    () =>
      taken
        ? koalaNameIdeasPage({
            taken: [...taken, ...(extra ? extra.split("\n") : [])],
            role,
            seed,
            count,
            page,
          })
        : [],
    [taken, extra, role, seed, count, page],
  );
  return { names, more: () => setPage((current) => current + 1) };
}
