import type {
  AnyContractProcedure,
  InferContractRouterInputs,
  InferContractRouterOutputs,
} from "@orpc/contract";
import { accountRpc } from "../account/account-rpc.js";
import { artifactsRpc } from "../artifacts/artifacts-rpc.js";
import { awaySummaryContract } from "../away-summary.js";
import { billingRpc } from "../billing/billing-rpc.js";
import { botsRpc } from "../bots/bots-rpc.js";
import { serverRpc } from "../clients/server-rpc.js";
import { computersRpc } from "../computers/computers-rpc.js";
import {
  consultantAdminContract,
  consultantContract,
  consultantSharesContract,
} from "../consultant.js";
import { devicesRpc } from "../devices/devices-rpc.js";
import { integrationsRpc } from "../integrations/integrations-rpc.js";
import { koalaAccessContract } from "../koala-access-rpc.js";
import { koalaAgentNamesContract } from "../koala-agent-names.js";
import { koalaChatsContract } from "../koala-chats.js";
import { koalaChecksContract } from "../koala-checks.js";
import {
  koalaApprovalsContract,
  koalaLessonsContract,
  koalaOutcomesContract,
  koalaProceduresContract,
  koalaWorkEventsContract,
} from "../koala-collaboration.js";
import { koalaDataLevelsContract } from "../koala-data-levels.js";
import { koalaJohnnyContract } from "../koala-johnny.js";
import { koalaJohnnyFollowContract } from "../koala-johnny-follow.js";
import { koalaJohnnyReviewContract } from "../koala-johnny-review.js";
import { koalaJohnnyStatusContract } from "../koala-johnny-status.js";
import { koalaMemoryKeeperContract } from "../koala-memory-keeper.js";
import { memoryReceiptsContract } from "../koala-memory-receipts.js";
import { koalaMemoryContract } from "../koala-memory-search.js";
import { koalaMemoryWriterContract } from "../koala-memory-writer.js";
import { koalaNewsContract } from "../koala-news.js";
import { koalaOfficinaContract } from "../koala-officina.js";
import { personCallsContract } from "../koala-person-calls.js";
import { practiceChatContract } from "../koala-practice-chat.js";
import {
  practiceEpisodesContract,
  practiceFactsContract,
  practiceSourcesContract,
} from "../koala-practice-memory.js";
import { practicesContract } from "../koala-practices.js";
import { koalaResultFilesContract } from "../koala-result-files.js";
import { koalaSpaceLookContract } from "../koala-space-look.js";
import { koalaTeamsContract } from "../koala-teams.js";
import { koalaWebReadingContract } from "../koala-web-reading.js";
import { meetingCalendarRpc } from "../meetings/calendar.js";
import { meetingsRpc } from "../meetings/meetings.js";
import { memorySheetsContract } from "../memory-sheets.js";
import { modelsRpc } from "../models/models-rpc.js";
import { routinesRpc } from "../routines/routines-rpc.js";
import { runsRpc } from "../runs/runs-rpc.js";
import { skillsRpc } from "../skills/skills-rpc.js";
import { spacesRpc } from "../spaces/spaces-rpc.js";
import { threadsRpc } from "../threads/threads-rpc.js";

export const appContract = {
  personCalls: personCallsContract,
  koalaAccess: koalaAccessContract,
  koalaChats: koalaChatsContract,
  koalaTeams: koalaTeamsContract,
  // Koala fork, koala dell'azienda (21/11/2026).
  koalaJohnnyFollow: koalaJohnnyFollowContract,
  koalaOfficina: koalaOfficinaContract,
  // Koala fork, lo stato di Johnny si vede (22/11/2026).
  koalaJohnnyStatus: koalaJohnnyStatusContract,
  koalaResultFiles: koalaResultFilesContract,
  koalaSpaceLook: koalaSpaceLookContract,
  // Koala fork, nome dalla scheda (22/11/2026).
  koalaAgentNames: koalaAgentNamesContract,
  koalaChecks: koalaChecksContract,
  koalaApprovals: koalaApprovalsContract,
  koalaProcedures: koalaProceduresContract,
  koalaLessons: koalaLessonsContract,
  koalaOutcomes: koalaOutcomesContract,
  koalaWorkEvents: koalaWorkEventsContract,
  koalaDataLevels: koalaDataLevelsContract,
  koalaJohnny: koalaJohnnyContract,
  koalaJohnnyReview: koalaJohnnyReviewContract,
  memorySheets: memorySheetsContract,
  memoryKeeper: koalaMemoryKeeperContract,
  koalaWebReading: koalaWebReadingContract,
  // Koala fork, bacheca «Novità» (21/11/2026).
  koalaNews: koalaNewsContract,
  memoryReceipts: memoryReceiptsContract,
  // Koala fork, memoria: ricerca unica e «Chiedi alla memoria» (23/11/2026).
  koalaMemory: koalaMemoryContract,
  // Koala fork, memoria: lo scrittore unico, fase 1 (24/11/2026), experimental.
  koalaMemoryWriter: koalaMemoryWriterContract,
  practices: practicesContract,
  practiceSources: practiceSourcesContract,
  practiceFacts: practiceFactsContract,
  practiceEpisodes: practiceEpisodesContract,
  practiceChat: practiceChatContract,
  awaySummary: awaySummaryContract,
  consultant: consultantContract,
  consultantAdmin: consultantAdminContract,
  consultantShares: consultantSharesContract,
  ...accountRpc,
  ...billingRpc,
  ...spacesRpc,
  ...serverRpc,
  ...computersRpc,
  ...devicesRpc,
  ...modelsRpc,
  ...botsRpc,
  ...threadsRpc,
  ...meetingsRpc,
  ...meetingCalendarRpc,
  ...routinesRpc,
  ...artifactsRpc,
  ...skillsRpc,
  ...integrationsRpc,
  ...runsRpc,
};

export type AppContract = typeof appContract;

type ProcedurePaths<Router, Prefix extends string = ""> = {
  [Key in keyof Router & string]: Router[Key] extends AnyContractProcedure
    ? `${Prefix}${Key}`
    : ProcedurePaths<Router[Key], `${Prefix}${Key}/`>;
}[keyof Router & string];

type AtPath<Tree, Path extends string> = Path extends `${infer Head}/${infer Rest}`
  ? Head extends keyof Tree
    ? AtPath<Tree[Head], Rest>
    : never
  : Path extends keyof Tree
    ? Tree[Path]
    : never;

/** A procedure's URL path under `/rpc/`, such as `bots/list`. */
export type RpcPath = ProcedurePaths<AppContract>;
type RpcInputs = { [Path in RpcPath]: AtPath<InferContractRouterInputs<AppContract>, Path> };
type RpcOutputs = { [Path in RpcPath]: AtPath<InferContractRouterOutputs<AppContract>, Path> };
export type RpcInput<Path extends RpcPath> = RpcInputs[Path];
export type RpcOutput<Path extends RpcPath> = RpcOutputs[Path];
