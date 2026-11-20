import { ORPCError } from "@orpc/server";
import { createAdapterContext } from "@rakazo/adapter-kit";
import type {
  KoalaPracticeActivityDto,
  KoalaPracticeChatDto,
  KoalaPracticeMessageDto,
  KoalaPracticeRequestDto,
} from "@rakazo/contracts";
import type {
  KoalaPracticeActivityView,
  KoalaPracticeChatView,
  KoalaPracticeMessageView,
  KoalaPracticeRequestView,
} from "@rakazo/db";
import {
  addKoalaSourceVersion,
  appliedModelRole,
  getKoalaPracticeChat,
  isConsultantAccount,
  KoalaPracticeError,
  koalaPracticeChatAgentChoices,
  koalaSourceFile,
  listKoalaConsultantPracticeChats,
  listKoalaPracticeActivity,
  listKoalaPracticeChats,
  listKoalaPracticeMessages,
  listKoalaPracticeRequests,
  listKoalaSources,
  openKoalaPracticeRequest,
  runAsTenant,
  sendKoalaPracticeMessage,
  setKoalaPracticeChatAgent,
  setKoalaPracticeRequestStatus,
} from "@rakazo/db";
import { askKoalaPracticeAgent } from "../koala-practice-chat-ask.js";
import {
  KOALA_CONSULTANT_MODEL_SPACE,
  koalaConsultantModel,
  koalaConsultantModelChoices,
} from "../koala-practice-chat-model.js";
import type { RouterContext } from "./context.js";
import {
  koalaDecodeSourceFile,
  koalaReadSourceText,
  koalaSourceDto,
} from "./koala-practice-memory.js";
import { koalaPracticeCall } from "./koala-practices.js";

/** Koala fork, chat di pratica: who writes, and in which company's space. */
export type KoalaPracticeChatScope = { spaceId: string; userId: string; consultant: boolean };

const iso = (value: Date | null) => value?.toISOString() ?? null;
export const koalaPracticeChatDto = (chat: KoalaPracticeChatView): KoalaPracticeChatDto => ({
  ...chat,
  lastMessageAt: iso(chat.lastMessageAt),
});
export const koalaPracticeMessageDto = (
  message: KoalaPracticeMessageView,
): KoalaPracticeMessageDto => ({ ...message, createdAt: message.createdAt.toISOString() });
const requestDto = (request: KoalaPracticeRequestView): KoalaPracticeRequestDto => ({
  ...request,
  createdAt: request.createdAt.toISOString(),
  updatedAt: request.updatedAt.toISOString(),
});
const activityDto = (activity: KoalaPracticeActivityView): KoalaPracticeActivityDto => ({
  ...activity,
  at: activity.at.toISOString(),
});

export function practiceChatRoutes({ authed, deps, connectModelCredential }: RouterContext) {
  /**
   * A company person works in their own space, whatever `spaceId` says. A consultant (whose
   * session has no space) enters the named company's space with their own identity: from there
   * on every read and write passes the database's check of their invitation to the practice.
   */
  const within = async <T>(
    actor: { userId: string; spaceId: string },
    spaceId: string | undefined,
    work: (scope: KoalaPracticeChatScope) => Promise<T>,
  ): Promise<T> => {
    const consultant = await isConsultantAccount(deps.prisma, actor.userId);
    if (consultant && !spaceId)
      throw new ORPCError("NOT_FOUND", { message: "Pratica non trovata" });
    const scope = {
      spaceId: consultant ? spaceId! : actor.spaceId,
      userId: actor.userId,
      consultant,
    };
    return runAsTenant({ spaceId: scope.spaceId, userId: scope.userId }, () =>
      koalaPracticeCall(() => work(scope)),
    );
  };
  return {
    practiceChat: {
      list: authed.practiceChat.list.handler(async ({ context }) => {
        const actor = context.actor;
        if (await isConsultantAccount(deps.prisma, actor.userId))
          return {
            side: "consultant" as const,
            companies: (await listKoalaConsultantPracticeChats(deps.prisma, actor.userId)).map(
              (company) => ({ ...company, chats: company.chats.map(koalaPracticeChatDto) }),
            ),
          };
        const chats = await listKoalaPracticeChats(deps.prisma, actor);
        const space = await deps.prisma.space.findUnique({
          where: { id: actor.spaceId },
          select: { name: true },
        });
        return {
          side: "company" as const,
          companies: [
            {
              spaceId: actor.spaceId,
              name: space?.name ?? "",
              chats: chats.map(koalaPracticeChatDto),
            },
          ],
        };
      }),
      messages: authed.practiceChat.messages.handler(({ context, input }) =>
        within(context.actor, input.spaceId, async (scope) => ({
          chat: koalaPracticeChatDto(
            await getKoalaPracticeChat(deps.prisma, scope, input.practiceId),
          ),
          messages: (
            await listKoalaPracticeMessages(deps.prisma, scope, input.practiceId, {
              after: input.after ? new Date(input.after) : undefined,
            })
          ).map(koalaPracticeMessageDto),
        })),
      ),
      send: authed.practiceChat.send.handler(({ context, input }) =>
        within(context.actor, input.spaceId, async (scope) => {
          const message = await sendKoalaPracticeMessage(deps.prisma, scope, {
            practiceId: input.practiceId,
            text: input.text,
          });
          const asked = input.askAgent
            ? await askKoalaPracticeAgent(deps, scope, input.practiceId, message)
            : { reply: null, agent: null };
          return {
            message: koalaPracticeMessageDto(message),
            reply: asked.reply ? koalaPracticeMessageDto(asked.reply) : null,
            agent: asked.agent,
          };
        }),
      ),
      model: authed.practiceChat.model.handler(async ({ context }) => {
        const actor = context.actor;
        if (await isConsultantAccount(deps.prisma, actor.userId)) {
          const own = await koalaConsultantModel(deps.prisma, actor.userId);
          return {
            side: "consultant" as const,
            model: own ? { provider: own.provider, modelId: own.modelId, label: own.label } : null,
            choices: koalaConsultantModelChoices(),
          };
        }
        // A company person writes with their own connections, as in any chat: shown, not set here.
        const { primary } = await appliedModelRole(deps.prisma, actor, "main");
        return {
          side: "company" as const,
          model: primary
            ? { provider: primary.provider, modelId: primary.modelId, label: primary.provider }
            : null,
          choices: [],
        };
      }),
      connectModel: authed.practiceChat.connectModel.handler(async ({ context, input, signal }) => {
        const actor = context.actor;
        if (!(await isConsultantAccount(deps.prisma, actor.userId)))
          throw new ORPCError("FORBIDDEN", {
            message: "Collega i tuoi modelli da Impostazioni, Modelli",
          });
        const admitted = koalaConsultantModelChoices().some(
          (choice) => choice.provider === input.provider && choice.models.includes(input.modelId),
        );
        if (!admitted)
          throw new ORPCError("BAD_REQUEST", { message: "Modello non ammesso da Koala" });
        // The consultant's own account: outside every company, as their session already is.
        await connectModelCredential(
          { ...actor, spaceId: KOALA_CONSULTANT_MODEL_SPACE },
          {
            provider: input.provider,
            apiKey: input.apiKey,
            modelId: input.modelId,
            makeDefault: true,
            scope: "account",
          },
          signal,
        );
        const own = await koalaConsultantModel(deps.prisma, actor.userId);
        if (!own) throw new ORPCError("BAD_REQUEST", { message: "Collegamento non riuscito" });
        return { model: { provider: own.provider, modelId: own.modelId, label: own.label } };
      }),
      agentChoices: authed.practiceChat.agentChoices.handler(({ context, input }) =>
        within(context.actor, undefined, async (scope) => {
          if (scope.consultant) throw new KoalaPracticeError("NOT_FOUND", "Pratica non trovata");
          return {
            agents: await koalaPracticeChatAgentChoices(deps.prisma, scope, input.practiceId),
          };
        }),
      ),
      setAgent: authed.practiceChat.setAgent.handler(({ context, input }) =>
        within(context.actor, undefined, async (scope) => {
          if (scope.consultant) throw new KoalaPracticeError("NOT_FOUND", "Pratica non trovata");
          await setKoalaPracticeChatAgent(deps.prisma, scope, input);
          return {
            chat: koalaPracticeChatDto(
              await getKoalaPracticeChat(deps.prisma, scope, input.practiceId),
            ),
          };
        }),
      ),
      documents: authed.practiceChat.documents.handler(({ context, input }) =>
        within(context.actor, input.spaceId, async (scope) => {
          await getKoalaPracticeChat(deps.prisma, scope, input.practiceId);
          return {
            documents: (await listKoalaSources(deps.prisma, scope, input.practiceId)).map(
              koalaSourceDto,
            ),
          };
        }),
      ),
      upload: authed.practiceChat.upload.handler(({ context, input }) =>
        within(context.actor, input.spaceId, async (scope) => {
          const chat = await getKoalaPracticeChat(deps.prisma, scope, input.practiceId);
          if (chat.status !== "open")
            throw new KoalaPracticeError("BAD_REQUEST", "La pratica è archiviata");
          const bytes = koalaDecodeSourceFile(input.contentBase64);
          const text = koalaReadSourceText(bytes, input.mimeType, input.fileName);
          const person = await deps.prisma.user.findUnique({
            where: { id: scope.userId },
            select: { name: true },
          });
          const storage = createAdapterContext(
            scope,
            `practice:${input.practiceId}`,
            `koala-practice-chat:${input.practiceId}`,
          );
          const stored = await deps.artifacts.put(
            { name: input.fileName, mimeType: input.mimeType, bytes },
            storage,
          );
          try {
            // A consultant's document is external content; a company person's is theirs.
            const added = await addKoalaSourceVersion(deps.prisma, scope, {
              practiceId: input.practiceId,
              title: input.fileName,
              file: {
                name: input.fileName,
                mimeType: input.mimeType,
                bytes,
                storageKey: stored.id,
              },
              documentDate: null,
              channel: "upload",
              origin: scope.consultant ? "external" : "person",
              broughtByName: person?.name.trim() || "Persona",
              ...text,
            });
            return {
              message: koalaPracticeMessageDto(
                await sendKoalaPracticeMessage(deps.prisma, scope, {
                  practiceId: input.practiceId,
                  text: input.text?.trim() || input.fileName,
                  sourceVersionId: added.versionId,
                }),
              ),
            };
          } catch (error) {
            // Nothing points at the stored bytes yet: remove them, keep the original error.
            await deps.artifacts.remove(stored.id, storage).catch(() => undefined);
            throw error;
          }
        }),
      ),
      download: authed.practiceChat.download.handler(({ context, input }) =>
        within(context.actor, input.spaceId, async (scope) => {
          await getKoalaPracticeChat(deps.prisma, scope, input.practiceId);
          const [version] = await deps.prisma.$queryRaw<{ practiceId: string }[]>`
            SELECT "practiceId" FROM koala_source_versions WHERE id = ${input.versionId}`;
          const file =
            version?.practiceId === input.practiceId
              ? await koalaSourceFile(deps.prisma, scope, input.versionId)
              : null;
          if (!file) throw new ORPCError("NOT_FOUND", { message: "File non trovato" });
          // Read now, after the check: no link that outlives the invitation is ever handed out.
          const bytes = await deps.artifacts.get(
            file.storageKey,
            createAdapterContext(scope, "practice", `koala-practice-chat-file:${input.versionId}`),
          );
          return {
            fileName: file.fileName,
            mimeType: file.mimeType,
            contentBase64: Buffer.from(bytes).toString("base64"),
          };
        }),
      ),
      requests: authed.practiceChat.requests.handler(({ context, input }) =>
        within(context.actor, input.spaceId, async (scope) => ({
          requests: (await listKoalaPracticeRequests(deps.prisma, scope, input.practiceId)).map(
            requestDto,
          ),
        })),
      ),
      openRequest: authed.practiceChat.openRequest.handler(({ context, input }) =>
        within(context.actor, input.spaceId, async (scope) => ({
          request: requestDto(
            await openKoalaPracticeRequest(deps.prisma, scope, {
              practiceId: input.practiceId,
              title: input.title,
            }),
          ),
        })),
      ),
      setRequest: authed.practiceChat.setRequest.handler(({ context, input }) =>
        within(context.actor, input.spaceId, async (scope) => ({
          request: requestDto(
            await setKoalaPracticeRequestStatus(deps.prisma, scope, {
              practiceId: input.practiceId,
              requestId: input.requestId,
              status: input.status,
            }),
          ),
        })),
      ),
      activity: authed.practiceChat.activity.handler(({ context, input }) =>
        within(context.actor, input.spaceId, async (scope) => ({
          activity: (await listKoalaPracticeActivity(deps.prisma, scope, input.practiceId)).map(
            activityDto,
          ),
        })),
      ),
    },
  };
}
