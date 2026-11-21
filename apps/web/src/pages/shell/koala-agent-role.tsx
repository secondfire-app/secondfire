/**
 * Koala fork, nome e ruolo (21/11/2026), drafts of Leonardo approved by the owner
 * (grafica/nome-ruolo-menu): the agent's name stays a person's name («Mario») and its role is a
 * grey label beside it («Coordinatore»). The team is a second label with the people icon. The
 * name never takes the agent's colour: green or orange on white do not read (contrast under 3:1).
 * An agent without a role shows no label, as before.
 */
import type { Bot } from "@rakazo/contracts";
import { Users } from "lucide-react";
import "./koala-agent-role.css";
import { useKoalaTeams } from "./koala-teams";

/** The grey label with the role; nothing for an agent without one. */
export function KoalaRoleTag({
  role,
  size = "row",
}: {
  role: string | null | undefined;
  /** row: sidebar and header; card: under the name on the agent's card. */
  size?: "row" | "card";
}) {
  const text = role?.trim();
  if (!text) return null;
  return (
    <span data-koala-role={size} dir="auto">
      {text}
    </span>
  );
}

/** The team label: the people icon and the team's name, or «N agenti» in the team's chat. */
export function KoalaTeamTag({ label }: { label: string }) {
  return (
    <span data-koala-team-tag="" dir="auto">
      <Users aria-hidden="true" />
      {label}
    </span>
  );
}

/** The first team the agent is in, for the label beside its role. */
export function useKoalaAgentTeam(botId: string | undefined) {
  const teams = useKoalaTeams();
  if (!botId) return null;
  return (
    teams.data?.teams.find((team) => team.members.some((member) => member.id === botId)) ?? null
  );
}

/** The role of an agent of the space, from the list the shell already holds. */
export function koalaRoleOf(
  bots: readonly Pick<Bot, "id" | "koalaRole">[],
  botId: string | undefined,
): string {
  return (botId ? bots.find((bot) => bot.id === botId)?.koalaRole : "")?.trim() ?? "";
}
