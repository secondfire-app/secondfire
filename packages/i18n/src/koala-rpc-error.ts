import { t } from "@lingui/core/macro";

/** Translate upstream RPC messages at the display boundary, keeping wire identifiers intact. */
export function translateKoalaRpcError(message: unknown): string | undefined {
  switch (message) {
    case "The bot is waiting for someone else":
      return t`The bot is waiting for someone else`;
    case "computer must be running":
      return t`computer must be running`;
    case "Computer is busy":
      return t`Computer is busy`;
    case "Model credentials changed; retry.":
      return t`Model credentials changed; retry.`;
    case "Connection not found":
      return t`Connection not found`;
    case "Unknown model for that connection":
      return t`Unknown model for that connection`;
    case "Maximum output tokens must be below the context limit.":
      return t`Maximum output tokens must be below the context limit.`;
    case "Too many models on this connection have their own settings":
      return t`Too many models on this connection have their own settings`;
    case "Credential not found":
      return t`Credential not found`;
    case "The bot is no longer waiting":
      return t`The bot is no longer waiting`;
    case "Could not take control of the computer":
      return t`Could not take control of the computer`;
    case "rakazo-shared and IDs starting with bot- are reserved for Rakazo.":
      return t`rakazo-shared and IDs starting with bot- are reserved for Rakazo.`;
    default:
      return undefined;
  }
}
