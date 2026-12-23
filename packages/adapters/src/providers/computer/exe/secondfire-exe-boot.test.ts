import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { BOOT_SCRIPT } from "./exe-boot.js";

const dockerfile = readFileSync(
  path.join(import.meta.dirname, "../../../../../../infra/sandboxes/computer/Dockerfile"),
  "utf8",
);

it("lets this and the previous release recognise a VM started from the current image", () => {
  const command = JSON.parse(dockerfile.match(/^CMD (\[.*\])$/m)![1]!) as string[];
  // The start script runs itself again under `$0`, so the process list keeps the image's name.
  const visible = `/bin/bash ${command.at(-1)}`;
  const currentCommand = BOOT_SCRIPT.match(/^command="(.*)"$/m)![1]!;
  // compat-shim(after v0.40.0): the name the previous release waits for.
  for (const awaited of [currentCommand, "/usr/local/bin/koala-computer"])
    expect(visible).toMatch(new RegExp(`^(/usr)?(/bin/)?bash ${awaited}$`));
});
