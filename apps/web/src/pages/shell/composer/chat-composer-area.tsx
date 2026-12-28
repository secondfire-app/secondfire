import { Trans, useLingui } from "@lingui/react/macro";
import type {
  AgentSkillCatalogEntry,
  Bot,
  Group,
  Me, // SECONDFIRE: web-alias-access
  // SECONDFIRE: johnny
  NavLink,
  ThreadMessage,
  ThreadSnapshot,
} from "@secondfire/contracts";
import type { SlashActionId } from "@secondfire/core";
import {
  chatThreadKey,
  isDiagnoseCommand,
  messageAuthorName,
  shownBotThreadId,
  sideChatQuestion,
} from "@secondfire/core";
// SECONDFIRE: local-voice
import { needsLocalVoice } from "@secondfire/secondfire-brand/voice";
import { Button, toast } from "@secondfire/ui-web";
import type { ComponentProps } from "react";
// SECONDFIRE: johnny
import { lazy, Suspense, useEffect, useState } from "react";
import { SecondfirePilotNotice } from "../../../components/computers/secondfire-pilot"; // SECONDFIRE: freefall-engine
import { ErrorBoundary } from "../../../components/ErrorBoundary";
import { forwardComposerOffers } from "../../../lib/composer/composer-draft";
import type { ArtifactTarget } from "../../../lib/pages/artifact-open";
import { lazyComponent } from "../../../lib/platform/preload-recovery";
// SECONDFIRE: johnny
import { createSpaceRpc } from "../../../lib/query/rpc";
import { useMemberLimits } from "../../../lib/spaces/space-policy";
import { watchJohnny } from "../chat/watch-johnny";
import type { Panel } from "../right-panel-state";
import type { SettingsSection } from "../shell-overlay-url";
import { Composer } from "./composer";
import { DiagnoseReply } from "./diagnose-reply";
import { SecondfireChatQueue, useSecondfireChatQueue } from "./secondfire-chat-queue"; // SECONDFIRE: chat-send-queue
import type { useComposerActions } from "./use-composer-actions";
import { useModelSignInRecovery } from "./use-model-sign-in-recovery";

const ComposerModelPicker = lazyComponent(() =>
  import("./composer-model-picker").then((module) => module.ComposerModelPicker),
);

type ComposerProps = ComponentProps<typeof Composer>;
// SECONDFIRE: johnny
const JohnnyStatus = lazy(() => import("@secondfire/secondfire-guide/johnny-status"));

/** The side chat reads one bot's chat; a group has no single bot to ask yet. */
const GROUP_HIDDEN_SLASH_ACTIONS: readonly SlashActionId[] = ["side-chat"];

/** The open chat's composer, under the transcript, with the teaching notice above it. */
export function ChatComposerArea({
  composer,
  inGroup,
  groupId,
  active,
  activeGroup,
  activeSnapshot,
  meId,
  memberName,
  recordingSkill,
  running,
  enterToSend,
  sendColors,
  modelPicker,
  onBotSaved,
  space, // SECONDFIRE: johnny
  phoneCallsEnabled,
  voiceCall,
  dictationTranscribe,
  artifactTarget,
  mentionTargets,
  agentSkills,
  onSlashOpen,
  openSettings,
  openChatSettings,
  startSideChat,
  setPanel,
  onDismissPanel,
  setModelFocusRequest,
}: {
  composer: ReturnType<typeof useComposerActions>;
  inGroup: boolean;
  groupId: string | undefined;
  active: Bot | undefined;
  activeGroup: Group | undefined;
  activeSnapshot: ThreadSnapshot | null;
  meId: string | undefined;
  memberName: (botId: string | undefined) => string | undefined;
  recordingSkill: boolean;
  running: boolean;
  enterToSend: boolean;
  sendColors: ComposerProps["sendColors"];
  /** The model picker's keyboard state, or null when the composer shows no model. */
  modelPicker: Omit<
    ComponentProps<typeof ComposerModelPicker>,
    "bot" | "disabled" | "onSaved" | "onConnect" | "onConnectProvider"
  > | null;
  onBotSaved: (bot: Bot) => void;
  // SECONDFIRE: johnny
  space?: (Pick<Me, "spaceId" | "webAliasRestricted"> & { navLinks?: NavLink[] }) | null; // SECONDFIRE: web-alias-access
  phoneCallsEnabled: boolean;
  voiceCall: ComposerProps["voiceCall"];
  dictationTranscribe: boolean | undefined;
  artifactTarget: ArtifactTarget;
  mentionTargets: ComposerProps["mentionTargets"];
  agentSkills: AgentSkillCatalogEntry[];
  onSlashOpen: () => void;
  openSettings: (
    section: SettingsSection,
    spaceId?: string | null,
    provider?: string | null,
  ) => void;
  openChatSettings: (kind: "bot" | "group", id: string) => void;
  startSideChat?: (question: string, clientNonce?: string) => Promise<boolean>;
  setPanel: (panel: Panel) => void;
  onDismissPanel?: ComposerProps["onDismissPanel"];
  setModelFocusRequest: (request: number) => void;
}) {
  const { t } = useLingui();
  const [diagnosing, setDiagnosing] = useState(false);
  const lockedModel = useMemberLimits().model;
  const failedRun = activeSnapshot?.run;
  const modelSignIn = useModelSignInRecovery(
    composer.displayedRunError,
    // Only the run's owner can renew the sign-in it used.
    failedRun?.userId === meId ? composer.displayedRunErrorId : null,
    (provider) => openSettings("models", null, provider),
  );
  const showModelPicker = Boolean(
    modelPicker && active && !inGroup && !composer.pointAsk && !lockedModel,
  );
  const openComposerModelPicker = showModelPicker
    ? () => modelPicker?.onOpenChange?.(true)
    : undefined;
  const modelFallback =
    showModelPicker && active && failedRun?.userId === meId && composer.retryRun
      ? { bot: active, onBotSaved, onRetryRun: composer.retryRun }
      : null;
  const chatKey = inGroup ? `group:${groupId}` : `bot:${active?.id}`;
  // A bot that moves this person between its shared and private chats leaves each its own draft.
  const point = composer.pointAsk;
  // SECONDFIRE: local-voice
  const threadId = inGroup
    ? activeGroup?.threadId
    : shownBotThreadId(active?.id, activeSnapshot, active?.threadId);
  const draftKey = inGroup ? chatKey : chatThreadKey(chatKey, threadId);
  const acceptsOffers = !point && !composer.sideThreadId;
  useEffect(
    () => (acceptsOffers ? forwardComposerOffers(chatKey, draftKey) : undefined),
    [chatKey, draftKey, acceptsOffers],
  );
  // SECONDFIRE: chat-send-queue
  const queueDisabled = space?.webAliasRestricted === true; // SECONDFIRE: web-alias-access
  const queue = useSecondfireChatQueue({
    composer,
    chat:
      point || composer.sideThreadId
        ? null
        : inGroup
          ? groupId
            ? { groupId }
            : null
          : active
            ? { botId: active.id }
            : null,
    draftKey,
    threadId,
    snapshot: activeSnapshot,
    enterToSend,
    disabled: queueDisabled, // SECONDFIRE: web-alias-access
  });
  if (!active && !activeGroup) return null;
  const { replyTarget } = composer;
  const authorOf = (message: ThreadMessage) =>
    messageAuthorName(message, meId, (botId) => memberName(botId) ?? active?.name, {
      you: t`You`,
      bot: t`Bot`,
    });
  const replyTargetName = replyTarget ? authorOf(replyTarget) : undefined;
  // SECONDFIRE: johnny
  const johnnySpaceId = space?.navLinks?.some(({ id }) => id === "koala-officina")
    ? space.spaceId
    : undefined;
  const openModels = () => {
    // A group's failed run belongs to one member; change that bot's model.
    const failedBotId = inGroup && composer.displayedRunError ? activeSnapshot?.run?.botId : null;
    if (active && !inGroup) {
      setPanel("settings");
      setModelFocusRequest(Date.now());
    } else if (failedBotId) {
      openChatSettings("bot", failedBotId);
      setModelFocusRequest(Date.now());
    } else openSettings("models");
  };
  const sendMessage: ComposerProps["onSend"] = async (text, ...rest) => {
    if (isDiagnoseCommand(text) && !composer.activePendingAttachments.length) {
      setDiagnosing(true);
      return true;
    }
    const question = inGroup || !active ? null : sideChatQuestion(text);
    if (question === null) return queue.send(text, ...rest); // SECONDFIRE: chat-send-queue
    if (!startSideChat) {
      toast.error(t`Send a message before starting a side chat.`);
      return false;
    }
    if (composer.activePendingAttachments.length || replyTarget || composer.replyQuotes.length) {
      toast.error(t`Open Side chat first to attach files or reply.`);
      return false;
    }
    return startSideChat(question, rest[1]);
  };
  const pointProps = point?.composerProps?.(point.state, point.active, active, inGroup);
  return (
    // Let messages continue behind the composer's rounded top corners.
    <div className={point ? "relative" : "pointer-events-none relative z-30 -mt-7"}>
      {/* SECONDFIRE: johnny */}
      {!point && johnnySpaceId && activeSnapshot?.threadId && (
        <Suspense fallback={null}>
          <JohnnyStatus
            key={activeSnapshot.threadId}
            spaceId={johnnySpaceId}
            threadId={activeSnapshot.threadId}
            watch={watchJohnny}
          />
        </Suspense>
      )}
      {diagnosing && (
        <DiagnoseReply
          target={{
            ...(inGroup
              ? { groupId }
              : { botId: active?.id, sideThreadId: composer.sideThreadId ?? undefined }),
            expectedThreadId: composer.sideThreadId ?? activeSnapshot?.threadId,
            messageId: replyTarget?.id,
          }}
          onClose={() => setDiagnosing(false)}
        />
      )}
      {recordingSkill ? (
        <div className="pointer-events-auto bg-background px-6 pb-2 text-center text-body-sm text-destructive">
          <Trans>Teaching in progress. Stop teaching before sending a new message.</Trans>
        </div>
      ) : null}
      {/* SECONDFIRE: freefall-engine */}
      {!point && !queueDisabled && (
        <SecondfirePilotNotice
          chat={
            inGroup
              ? { groupId }
              : { botId: active?.id, sideThreadId: composer.sideThreadId ?? undefined }
          }
        />
      )}
      {/* SECONDFIRE: chat-send-queue */}
      {/* SECONDFIRE: web-alias-access */}
      {!queueDisabled && <SecondfireChatQueue queue={queue} disabled={recordingSkill} />}
      <Composer
        key={draftKey}
        draftKey={point ? "" : draftKey}
        groupMembers={inGroup ? (activeSnapshot?.members ?? activeGroup?.members ?? []) : undefined}
        {...pointProps}
        // SECONDFIRE: local-voice
        localVoice={{
          threadId,
          localOnly:
            (import.meta.env.SECONDFIRE_PILOT ?? import.meta.env.KOALA_PILOT)
              ? () =>
                  needsLocalVoice(
                    () => createSpaceRpc(space?.spaceId ?? null).threads.get(artifactTarget),
                    threadId,
                  )
              : undefined,
        }}
        enterToSend={enterToSend}
        sendColors={sendColors}
        modelPicker={
          modelPicker && active && !inGroup && !point && !lockedModel ? (
            <ErrorBoundary
              fallback={
                <Button
                  type="button"
                  variant="link"
                  disabled={recordingSkill}
                  onClick={openModels}
                  className="h-auto p-0 text-label text-muted-foreground"
                >
                  {t`Change model`}
                </Button>
              }
            >
              <Suspense fallback={null}>
                <ComposerModelPicker
                  bot={active}
                  disabled={recordingSkill}
                  {...modelPicker}
                  onConnect={() => openSettings("models")}
                  onConnectProvider={(provider) => openSettings("models", null, provider)}
                  onSaved={onBotSaved}
                />
              </Suspense>
            </ErrorBoundary>
          ) : undefined
        }
        activeName={inGroup ? (activeGroup?.name ?? activeSnapshot?.groupName) : active?.name}
        running={running}
        disabled={recordingSkill || pointProps?.disabled}
        pendingAttachments={composer.activePendingAttachments}
        attachmentNotice={composer.attachmentNotice}
        sendError={composer.sendError}
        imageConfirmation={composer.imageConfirmation}
        onDraftEdited={composer.clearImageConfirmation}
        onOpenModels={openModels}
        onOpenConnections={() => openSettings("models")}
        onOpenBilling={() => openSettings("billing")}
        runError={composer.displayedRunError}
        runErrorId={composer.displayedRunErrorId}
        modelSignIn={modelSignIn}
        modelFallback={modelFallback}
        onSwitchModel={openComposerModelPicker}
        onRunErrorPresented={composer.handleRunErrorPresented}
        onDismissError={composer.dismissComposerError}
        onRetryRun={composer.retryRun}
        sending={composer.sending || composer.stopping}
        stopping={composer.stopping}
        fileInputRef={composer.fileInputRef}
        onAttachmentPick={composer.onAttachmentPick}
        onRemoveAttachment={composer.removeAttachment}
        onSend={sendMessage}
        onStop={composer.stopRun}
        onDismissPanel={onDismissPanel}
        phoneCallsEnabled={phoneCallsEnabled}
        voiceCall={point ? undefined : voiceCall}
        dictationTranscribe={dictationTranscribe}
        artifactTarget={artifactTarget}
        replyTarget={replyTarget}
        replyQuotes={composer.replyQuotes}
        quoteActions={{
          authorOf,
          remove: composer.removeQuote,
          comment: composer.setQuoteComment,
        }}
        replyTargetName={replyTargetName}
        onClearReply={composer.clearReply}
        mentionTargets={mentionTargets}
        agentSkills={agentSkills}
        onSlashOpen={onSlashOpen}
        hiddenSlashActions={!startSideChat ? GROUP_HIDDEN_SLASH_ACTIONS : undefined}
        onSlashAction={(action) => {
          if (action === "diagnose") {
            setDiagnosing(true);
            return;
          }
          if (action === "side-chat") {
            void startSideChat?.("");
            return;
          }
          if (action === "chat-settings") {
            setPanel(inGroup ? "group-settings" : "settings");
            return;
          }
          if (action === "settings-general") {
            openSettings("general");
            return;
          }
          if (action === "settings-usage" && !queueDisabled) {
            // SECONDFIRE: web-alias-access
            openSettings("usage");
          }
        }}
      />
    </div>
  );
}
