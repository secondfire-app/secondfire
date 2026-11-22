/**
 * Koala fork, nome suggerito (21/11/2026), approved by the owner: once a role is chosen or
 * written for a new agent, Koala proposes an Italian person's name nobody in the space has; the
 * person may change it, or ask for another with a key. A name the person typed is never replaced.
 */
import {
  koalaRoleIsFeminine,
  suggestKoalaAgentName,
  suggestKoalaAgentNames,
} from "@rakazo/contracts";
import { useEffect, useRef, useState } from "react";

export function useKoalaSuggestedName(taken: readonly string[], role: string) {
  const [name, setTyped] = useState("");
  // The names this sheet has shown: «another» never comes back to one of them while others are free.
  const shown = useRef<string[]>([]);
  // True while the field holds Koala's proposal (or nothing): a new proposal may replace it.
  const proposed = useRef(true);
  const propose = () => {
    // Nome dalla scheda (22/11/2026): a role that names a woman («Redattrice») gets a woman's
    // name; any other role keeps the balance of the space, as before.
    const next = koalaRoleIsFeminine(role)
      ? suggestKoalaAgentNames({ taken, avoid: shown.current, role, count: 1 })[0]!
      : suggestKoalaAgentName({ taken, avoid: shown.current });
    shown.current = [...shown.current, next];
    proposed.current = true;
    setTyped(next);
  };
  const hasRole = role.trim().length > 0;
  // Only a role appearing proposes a name; the other values are read as they are then.
  useEffect(() => {
    if (hasRole && proposed.current && !name) propose();
  }, [hasRole]);
  return {
    name,
    setName: (value: string) => {
      proposed.current = value.trim() === "";
      setTyped(value);
    },
    another: propose,
  };
}
