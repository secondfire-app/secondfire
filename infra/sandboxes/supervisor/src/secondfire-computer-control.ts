import { createHash } from "node:crypto";
import type Docker from "dockerode";

const CONTROL_TOKEN_LABEL = "secondfire.desktop.control-token";
// compat-shim(after v0.40.0): computers created before the rename carry only this label, and a
// supervisor from before it reads only this one.
const FORMER_CONTROL_TOKEN_LABEL = "koala.desktop.control-token";

export function computerControlCredentials(token: string | undefined): {
  env: string[];
  labels: Record<string, string>;
} {
  const digest = token ? createHash("sha256").update(token).digest("hex") : undefined;
  return {
    env: digest
      ? [`SECONDFIRE_DESKTOP_CONTROL_DIGEST=${digest}`, `KOALA_DESKTOP_CONTROL_DIGEST=${digest}`]
      : [],
    labels: token ? { [CONTROL_TOKEN_LABEL]: token, [FORMER_CONTROL_TOKEN_LABEL]: token } : {},
  };
}

/** Both labels are written together, so two different tokens mean the computer is not ours to drive. */
export function readComputerControlToken(info: Docker.ContainerInspectInfo) {
  const token = info.Config.Labels?.[CONTROL_TOKEN_LABEL];
  const former = info.Config.Labels?.[FORMER_CONTROL_TOKEN_LABEL];
  if (token !== undefined && former !== undefined && token !== former)
    throw new Error("The computer's two control token labels do not match");
  return token ?? former;
}
