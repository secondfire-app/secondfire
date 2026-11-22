/**
 * Koala fork, nome e ruolo (21/11/2026), approved by the owner. Every agent has a person's name
 * and a role, and says both in its system context. Where it introduces itself or signs, the
 * signature is «<Nome>, assistente AI di <azienda>»: the transparency the European AI Act asks
 * for, so an agent never passes for a human being.
 */
import {
  KOALA_IDENTITY_NOT_A_PERSON,
  koalaIdentityName,
  koalaIdentitySignatureRule,
} from "@rakazo/contracts";
import type { PrismaClient } from "@rakazo/db";

/** «Giulia, assistente AI di Ferramenta Lucciola»; without a company, «Giulia, assistente AI». */
export function koalaSignature(name: string, company?: string | null): string {
  const who = name.trim();
  const where = company?.trim();
  return where ? `${who}, assistente AI di ${where}` : `${who}, assistente AI`;
}

/** The lines of the system context that say who the agent is. */
export function koalaIdentityInstruction(
  bot: { name: string; koalaRole?: string | null },
  company?: string | null,
): string {
  const role = bot.koalaRole?.trim();
  const name = bot.name.trim();
  // The lines live in @rakazo/contracts with the filter that keeps them out of messages and
  // previews (koalaWithoutIdentityInstruction), so the two cannot drift apart.
  return [
    koalaIdentityName(name, role),
    KOALA_IDENTITY_NOT_A_PERSON,
    koalaIdentitySignatureRule(koalaSignature(name, company)),
  ].join(" ");
}

/** The name of the company the agent's space belongs to; empty when it cannot be read. */
export async function koalaCompanyName(
  prisma: Pick<PrismaClient, "space">,
  spaceId: string,
): Promise<string> {
  try {
    const space = await prisma.space.findUnique({
      where: { id: spaceId },
      select: { organization: { select: { name: true } } },
    });
    return space?.organization.name.trim() ?? "";
  } catch {
    // Without the company the signature is «<Nome>, assistente AI»: still an AI, never a person.
    return "";
  }
}
