import { createHash } from "node:crypto";
import type Docker from "dockerode";

const CONTROL_TOKEN_LABEL = "koala.desktop.control-token";

export function computerControlCredentials(token: string | undefined): {
  env: string[];
  labels: Record<string, string>;
} {
  const digest = token ? createHash("sha256").update(token).digest("hex") : undefined;
  return {
    env: digest
      ? [`SECONDFIRE_DESKTOP_CONTROL_DIGEST=${digest}`, `KOALA_DESKTOP_CONTROL_DIGEST=${digest}`]
      : [],
    labels: token ? { [CONTROL_TOKEN_LABEL]: token } : {},
  };
}

export function readComputerControlToken(info: Docker.ContainerInspectInfo) {
  return info.Config.Labels?.[CONTROL_TOKEN_LABEL];
}
