import type { ToolQuestion, ToolQuestionAnswer } from "@secondfire/contracts";

export interface AdapterContext {
  /** A running check made to use the machine may extend its provider deadline. */
  forExecution?: boolean;
  operationId: string;
  traceId: string;
  spaceId: string;
  userId: string;
  botId?: string;
  runId?: string;
  threadId?: string; // SECONDFIRE: memory
  privateMemberUserId?: string; // SECONDFIRE: memory
  modelLocation?: "external" | "enclave" | "local"; // SECONDFIRE: memory
  /** A stored route selects by identity, so discovery may include colliding display names. */
  pinnedWatch?: boolean;
  /** Offer MCP catalogs without connecting to remote servers during chat setup. */
  mcpDiscovery?: "deferred" | "resume";
  /** Opaque fence for releasing a graphical screen without tearing down its replacement. */
  screenLeaseId?: string;
  /** Retain a completed run's screen for reuse by this bot. */
  keepScreenWarm?: boolean;
  /** When releasing a screen after cancel, also stop orphaned browser work on that screen. */
  cancelRunWork?: boolean;
  /** The computer start a Pilot run began on. */
  pilotBoot?: string; // SECONDFIRE: freefall-engine
  /** "<container id> <start>" a Pilot Stop turned off: it starts again as it is. */
  pilotKeep?: string; // SECONDFIRE: freefall-engine
  /** A job of Pilot has, or had, a computer beside the start that a Stop turns off. */
  pilotBeside?: boolean; // SECONDFIRE: freefall-engine
  /** Close the browser when the run's desktop route ends. */
  browserEgressActive?: boolean;
  signal: AbortSignal;
  /** Asks the person who owns the run a tool server's question and waits for the answer. Absent
   * when the run has nobody to ask; the question is then declined. */
  askPerson?: ToolAsk;
  /** Reads a file from the bot's computer for a tool's file input. Absent outside a run. */
  readComputerFile?: (path: string) => Promise<ComputerFile>;
  /**
   * Every connector awaits it right before each remote call leaves, once nothing is left to
   * prepare, with the account reference that call uses. It throws when the call must not leave.
   * One that uploads files first reads them all and awaits it with "upload" before the first byte.
   */
  confirmCall?: (account: string | undefined, before?: "upload") => Promise<void>; // SECONDFIRE: command-lab
  /** Takes the whole answer of a remote call, when the events of `execute` leave part of it out. */
  answered?: (tool: string, answer: unknown) => void; // SECONDFIRE: command-lab
  /** Organization identity for a managed connector authorization. */
  organizationId?: string;
  /** Connected external accounts available to this run, including their owning connector. */
  connectedConnections?: ConnectedConnector[];
}

export interface ComputerFile {
  name: string;
  mimeType: string;
  content: Uint8Array;
}

export type ToolAsk = (question: ToolQuestion, signal: AbortSignal) => Promise<ToolQuestionAnswer>;

export interface ConnectedConnector {
  id: string;
  connectorId: string;
  externalId: string;
  displayName: string;
  providerRef?: string;
  organizationId?: string;
}

export interface AdapterDescriptor<TCapabilities> {
  id: string;
  contractVersion: string;
  adapterVersion: string;
  capabilities: TCapabilities;
}
