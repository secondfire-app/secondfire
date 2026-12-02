import { createHash } from "node:crypto";
import { ORPCError } from "@orpc/server";
import { createAdapterContext } from "@rakazo/adapter-kit";
import { koalaPickerAdmits } from "@rakazo/adapters";
import type {
  KoalaPracticeActivityDto,
  KoalaPracticeChatDto,
  KoalaPracticeMessageDto,
  KoalaPracticeRequestDto,
} from "@rakazo/contracts";
import { ConsultantEmail, KOALA_DEFAULT_DATA_LEVEL } from "@rakazo/contracts";
import type {
  KoalaPracticeActivityView,
  KoalaPracticeChatView,
  KoalaPracticeMessageView,
  KoalaPracticeRequestView,
} from "@rakazo/db";
import {
  addKoalaPracticePerson,
  addKoalaSourceVersion,
  ConsultantError,
  cancelKoalaPracticeInvite,
  claimKoalaPracticeInvites,
  createConsultantService,
  getKoalaPractice,
  getKoalaPracticeChat,
  inviteKoalaPracticeConsultant,
  isConsultantAccount,
  KoalaPracticeError,
  koalaCompanyConsultantByEmail,
  koalaConsultantInviteId,
  koalaPracticeChatAgentChoices,
  koalaPracticeVersionLevels,
  koalaSourceFile,
  listKoalaConsultantPracticeChats,
  listKoalaPracticeActivity,
  listKoalaPracticeChats,
  listKoalaPracticeInvites,
  listKoalaPracticeMessages,
  listKoalaPracticeRequests,
  listKoalaSources,
  openKoalaPracticeRequest,
  runAsTenant,
  SpaceOwnerRequiredError,
  sendKoalaPracticeMessage,
  setKoalaPracticeChatAgent,
  setKoalaPracticeRequestStatus,
} from "@rakazo/db";
import { windowCounter } from "../http/window-counter.js";
import { askKoalaPracticeAgent } from "../koala-practice-chat-ask.js";
import { companyPracticeModel } from "../koala-practice-chat-model.js";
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

export function practiceChatRoutes(ctx: RouterContext) {
  const { authed, deps } = ctx;
  const companyModelsOnly = () => {
    throw new ORPCError("FORBIDDEN", {
      message:
        "Il modello delle pratiche lo sceglie l’azienda cliente. Non puoi collegare un modello personale.",
    });
  };
  const consultants = createConsultantService(deps.prisma);
  // Per person, per minute: messages, questions to the agent, documents, invitations.
  const sends = windowCounter(60_000);
  const asks = windowCounter(60_000);
  const uploads = windowCounter(60_000);
  const invitations = windowCounter(60_000);
  const limited = (count: number, max: number) => {
    if (count > max)
      throw new ORPCError("TOO_MANY_REQUESTS", {
        message: "Troppi tentativi. Riprova fra un minuto.",
      });
  };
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
  /** A practice the company person manages; the consultant and everyone else get «not found». */
  const managedPractice = async (scope: KoalaPracticeChatScope, practiceId: string) => {
    const practice = scope.consultant
      ? null
      : await getKoalaPractice(deps.prisma, scope, practiceId);
    if (!practice?.canManage) throw new KoalaPracticeError("NOT_FOUND", "Pratica non trovata");
    return practice;
  };
  return {
    practiceChat: {
      list: authed.practiceChat.list.handler(async ({ context }) => {
        const actor = context.actor;
        if (await isConsultantAccount(deps.prisma, actor.userId)) {
          // Practices they were invited to since: taken now, checked by the database.
          await claimKoalaPracticeInvites(deps.prisma);
          return {
            side: "consultant" as const,
            companies: (await listKoalaConsultantPracticeChats(deps.prisma, actor.userId)).map(
              (company) => ({ ...company, chats: company.chats.map(koalaPracticeChatDto) }),
            ),
          };
        }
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
      send: authed.practiceChat.send.handler(({ context, input }) => {
        limited(sends(context.actor.userId), 30);
        if (input.askAgent) limited(asks(context.actor.userId), 10);
        return within(context.actor, input.spaceId, async (scope) => {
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
        });
      }),
      model: authed.practiceChat.model.handler(async ({ context, input }) => {
        const consultant = await isConsultantAccount(deps.prisma, context.actor.userId);
        const selected = input?.practiceId
          ? await within(context.actor, input.spaceId, (scope) =>
              companyPracticeModel(deps.prisma, scope, input.practiceId!),
            )
          : null;
        return {
          side: consultant ? ("consultant" as const) : ("company" as const),
          model: selected
            ? {
                provider: selected.provider,
                modelId: selected.modelId,
                label: selected.label,
                available: koalaPickerAdmits(selected.provider, selected.modelId),
              }
            : null,
          choices: [],
          subscriptions: [],
        };
      }),
      beginOAuth: authed.practiceChat.beginOAuth.handler(companyModelsOnly),
      submitOAuthCode: authed.practiceChat.submitOAuthCode.handler(companyModelsOnly),
      completeOAuth: authed.practiceChat.completeOAuth.handler(companyModelsOnly),
      finishOAuth: authed.practiceChat.finishOAuth.handler(companyModelsOnly),
      cancelOAuth: authed.practiceChat.cancelOAuth.handler(companyModelsOnly),
      connectModel: authed.practiceChat.connectModel.handler(companyModelsOnly),
      inviteConsultant: authed.practiceChat.inviteConsultant.handler(({ context, input }) => {
        limited(invitations(context.actor.userId), 10);
        return within(context.actor, undefined, async (scope) => {
          const practice = await managedPractice(scope, input.practiceId);
          if (practice.status !== "open")
            throw new KoalaPracticeError("BAD_REQUEST", "La pratica è archiviata");
          const email = ConsultantEmail.safeParse(input.email);
          if (!email.success)
            throw new KoalaPracticeError("BAD_REQUEST", "Indica un indirizzo email valido");
          const known = await koalaCompanyConsultantByEmail(deps.prisma, scope.spaceId, email.data);
          if (known) {
            await addKoalaPracticePerson(deps.prisma, scope, {
              practiceId: input.practiceId,
              userId: known,
              role: "consultant",
            });
            return { status: "added" as const, url: null, expiresAt: null };
          }
          // A new consultant of the company: the owner's invitation, exactly as today.
          let invite: { token: string; url: string; expiresAt: string };
          try {
            invite = await consultants.invite(context.actor, deps.env.webOrigin, email.data);
          } catch (error) {
            if (error instanceof SpaceOwnerRequiredError)
              throw new ORPCError("FORBIDDEN", {
                message: "Solo il titolare può invitare un nuovo commercialista nell'azienda",
              });
            if (error instanceof ConsultantError)
              throw new ORPCError(error.code, { message: error.message });
            throw error;
          }
          await inviteKoalaPracticeConsultant(deps.prisma, scope, {
            practiceId: input.practiceId,
            email: email.data,
            consultantInviteId: await koalaConsultantInviteId(
              deps.prisma,
              createHash("sha256").update(invite.token).digest("hex"),
            ),
          });
          return { status: "invited" as const, url: invite.url, expiresAt: invite.expiresAt };
        });
      }),
      invites: authed.practiceChat.invites.handler(({ context, input }) =>
        within(context.actor, undefined, async (scope) => {
          await managedPractice(scope, input.practiceId);
          return {
            invites: (await listKoalaPracticeInvites(deps.prisma, scope, input.practiceId)).map(
              (invite) => ({
                ...invite,
                createdAt: invite.createdAt.toISOString(),
                expiresAt: invite.expiresAt.toISOString(),
              }),
            ),
          };
        }),
      ),
      cancelInvite: authed.practiceChat.cancelInvite.handler(({ context, input }) =>
        within(context.actor, undefined, async (scope) => {
          await managedPractice(scope, input.practiceId);
          await cancelKoalaPracticeInvite(deps.prisma, scope, input);
          return { ok: true as const };
        }),
      ),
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
          const levels = await koalaPracticeVersionLevels(deps.prisma, scope, input.practiceId);
          return {
            documents: (await listKoalaSources(deps.prisma, scope, input.practiceId)).map(
              (source) => {
                const dto = koalaSourceDto(source);
                return {
                  ...dto,
                  versions: dto.versions.map((version) => ({
                    ...version,
                    level: levels.get(version.id) ?? KOALA_DEFAULT_DATA_LEVEL,
                  })),
                };
              },
            ),
          };
        }),
      ),
      upload: authed.practiceChat.upload.handler(({ context, input }) => {
        limited(uploads(context.actor.userId), 10);
        return within(context.actor, input.spaceId, async (scope) => {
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
              // Livelli: whoever uploads chooses; nothing chosen stays Privato.
              level: input.level,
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
        });
      }),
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
