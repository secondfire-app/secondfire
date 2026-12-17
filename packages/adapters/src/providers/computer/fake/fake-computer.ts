import { DEFAULT_COMPUTER_SCREEN } from "@rakazo/core";
import type { ComputerProviderDefinition } from "../../../computers/computer-provider-descriptor.js";
import { commandLabEnabled } from "./koala-command-lab.js"; // KOALA: command-lab

export const fakeComputer: ComputerProviderDefinition = {
  capabilities: {
    terminal: true,
    inPlaceUpdate: true,
    nativeShell: false,
    runsOnUserMachine: false,
    screen: DEFAULT_COMPUTER_SCREEN,
    serverHomeMount: "never",
    serverOwnsStoredTeamHome: false,
    storedHomeIsBackup: false,
    devSandboxes: true,
    // KOALA: command-lab
    get commandPreviewLab() {
      return commandLabEnabled() || undefined;
    },
  },
  async create() {
    const { FakeSandboxProvider } = await import("./fake-sandbox.js");
    return new FakeSandboxProvider();
  },
};
