/**
 * Koala fork, nome e ruolo (21/11/2026), approved by the owner. Every agent has a person's name
 * and a role, and says both in its system context. Where it introduces itself or signs, the
 * signature is «<Nome>, assistente AI di <azienda>»: the transparency the European AI Act asks
 * for, so an agent never passes for a human being.
 */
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
  return [
    role ? `Your name is ${name} and your role is ${role}.` : `Your name is ${name}.`,
    "You are an AI assistant, not a person: never say or suggest that you are a human being, and if someone asks, say plainly that you are an AI assistant.",
    `When you introduce yourself to someone, or sign a message, an email or a document, use exactly this signature: «${koalaSignature(name, company)}».`,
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
