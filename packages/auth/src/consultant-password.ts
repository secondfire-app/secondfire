import { MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH } from "@rakazo/core";
import { ConsultantError } from "@rakazo/db";
import { isPasswordBreached } from "./breached-password.js";
import type { Auth } from "./index.js";

/** The same password hash, length bounds and optional breach check as ordinary email signup. */
export async function consultantPasswordHash(
  auth: Auth,
  password: string,
  checkBreaches: boolean,
): Promise<string> {
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH)
    throw new ConsultantError(
      "BAD_REQUEST",
      `La password deve contenere da ${MIN_PASSWORD_LENGTH} a ${MAX_PASSWORD_LENGTH} caratteri`,
    );
  const context = await auth.$context;
  if (checkBreaches) {
    let compromised = false;
    try {
      compromised = await isPasswordBreached(password);
    } catch (error) {
      context.logger.error("Breached password check unavailable", error);
    }
    if (compromised)
      throw new ConsultantError(
        "BAD_REQUEST",
        "Questa password compare in una violazione di dati. Scegline un'altra.",
      );
  }
  return context.password.hash(password);
}
