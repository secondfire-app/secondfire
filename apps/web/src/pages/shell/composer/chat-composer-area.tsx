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
  lastAssistantReplyAt,
  messageAuthorName,
  shownBotThreadId,
  sideChatQuestion,
} from "@secondfire/core";
// SECONDFIRE: local-voice
import { needsLocalVoice } from "@secondfire/secondfire-brand/voice";
import { Button, toast } from "@secondfire/ui-web";
import type { ComponentProps } from "react";
// SECONDFIRE: johnny
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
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
export const ChatComposerArea = memo(function ChatComposerArea({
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
  onMentionOpen,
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
    "bot" | "disabled" | "lastReplyAt" | "onSaved" | "onConnect" | "onConnectProvider"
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
  onMentionOpen?: () => void;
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
  const openModelsProvider = useCallback(
    (provider: string) => openSettings("models", null, provider),
    [openSettings],
  );
  const modelSignIn = useModelSignInRecovery(
    composer.displayedRunError,
    // Only the run's owner can renew the sign-in it used.
    failedRun?.userId === meId ? composer.displayedRunErrorId : null,
    openModelsProvider,
  );
  const showModelPicker = Boolean(
    modelPicker && active && !inGroup && !composer.pointAsk && !lockedModel,
  );
  const modelPickerOnOpenChange = modelPicker?.onOpenChange;
  const openComposerModelPicker = useMemo(
    () => (showModelPicker ? () => modelPickerOnOpenChange?.(true) : undefined),
    [showModelPicker, modelPickerOnOpenChange],
  );
  const failedRunOwned = failedRun?.userId === meId;
  const retryRun = composer.retryRun;
  const modelFallback = useMemo(
    () =>
      showModelPicker && active && failedRunOwned && retryRun
        ? { bot: active, onBotSaved, onRetryRun: retryRun }
        : null,
    [showModelPicker, active, failedRunOwned, onBotSaved, retryRun],
  );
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
  // SECONDFIRE: chat-send-queue
  const queueRef = useRef(queue);
  queueRef.current = queue;
  // SECONDFIRE: johnny
  const johnnySpaceId = space?.navLinks?.some(({ id }) => id === "koala-officina")
    ? space.spaceId
    : undefined;
  const activeNameForAuthor = active?.name;
  const authorOf = useCallback(
    (message: ThreadMessage) =>
      messageAuthorName(message, meId, (botId) => memberName(botId) ?? activeNameForAuthor, {
        you: t`You`,
        bot: t`Bot`,
      }),
    [meId, memberName, activeNameForAuthor, t],
  );
  const failedBotId = inGroup && composer.displayedRunError ? activeSnapshot?.run?.botId : null;
  const openModels = useCallback(() => {
    // A group's failed run belongs to one member; change that bot's model.
    if (active && !inGroup) {
      setPanel("settings");
      setModelFocusRequest(Date.now());
    } else if (failedBotId) {
      openChatSettings("bot", failedBotId);
      setModelFocusRequest(Date.now());
    } else openSettings("models");
  }, [
    active,
    inGroup,
    failedBotId,
    setPanel,
    setModelFocusRequest,
    openChatSettings,
    openSettings,
  ]);
  const openConnections = useCallback(() => openSettings("models"), [openSettings]);
  const openBilling = useCallback(() => openSettings("billing"), [openSettings]);
  // SECONDFIRE: translations
  const sendStateRef = useRef({
    composer,
    inGroup,
    active,
    startSideChat,
    replyTarget: composer.replyTarget,
  }); // SECONDFIRE: translations
  sendStateRef.current = {
    composer,
    inGroup,
    active,
    startSideChat,
    replyTarget: composer.replyTarget,
  };
  // SECONDFIRE: translations
  // The macro only sees a plain `t`: one read from the ref would show an empty notice.
  const sendMessage: ComposerProps["onSend"] = useCallback(
    async (text, ...rest) => {
      const current = sendStateRef.current;
      if (isDiagnoseCommand(text) && !current.composer.activePendingAttachments.length) {
        setDiagnosing(true);
        return true;
      }
      const question = current.inGroup || !current.active ? null : sideChatQuestion(text);
      if (question === null) return queueRef.current.send(text, ...rest); // SECONDFIRE: chat-send-queue
      if (!current.startSideChat) {
        toast.error(t`Send a message before starting a side chat.`);
        return false;
      }
      if (
        current.composer.activePendingAttachments.length ||
        current.replyTarget ||
        current.composer.replyQuotes.length
      ) {
        toast.error(t`Open Side chat first to attach files or reply.`);
        return false;
      }
      return current.startSideChat(question, rest[1]);
    },
    [t],
  );
  const removeQuote = composer.removeQuote;
  const setQuoteComment = composer.setQuoteComment;
  const quoteActions = useMemo(
    () => ({
      authorOf,
      remove: removeQuote,
      comment: setQuoteComment,
    }),
    [authorOf, removeQuote, setQuoteComment],
  );
  const handleSlashAction = useCallback(
    (action: SlashActionId) => {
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
      // SECONDFIRE: web-alias-access
      if (action === "settings-usage" && !queueDisabled) {
        openSettings("usage");
      }
    },
    [startSideChat, setPanel, inGroup, openSettings, queueDisabled], // SECONDFIRE: web-alias-access
  );
  const lastReplyAt = useMemo(() => lastAssistantReplyAt(activeSnapshot), [activeSnapshot]);
  const modelPickerElement = useMemo(
    () =>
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
              lastReplyAt={lastReplyAt}
              {...modelPicker}
              onConnect={openConnections}
              onConnectProvider={openModelsProvider}
              onSaved={onBotSaved}
            />
          </Suspense>
        </ErrorBoundary>
      ) : undefined,
    [
      modelPicker,
      active,
      inGroup,
      point,
      lockedModel,
      recordingSkill,
      lastReplyAt,
      openModels,
      t,
      openConnections,
      openModelsProvider,
      onBotSaved,
    ],
  );
  if (!active && !activeGroup) return null;
  const { replyTarget } = composer;
  const replyTargetName = replyTarget ? authorOf(replyTarget) : undefined;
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
        modelPicker={modelPickerElement}
        activeName={inGroup ? (activeGroup?.name ?? activeSnapshot?.groupName) : active?.name}
        running={running}
        disabled={recordingSkill || pointProps?.disabled}
        pendingAttachments={composer.activePendingAttachments}
        attachmentNotice={composer.attachmentNotice}
        sendError={composer.sendError}
        imageConfirmation={composer.imageConfirmation}
        onDraftEdited={composer.clearImageConfirmation}
        onOpenModels={openModels}
        onOpenConnections={openConnections}
        onOpenBilling={openBilling}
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
        quoteActions={quoteActions}
        replyTargetName={replyTargetName}
        onClearReply={composer.clearReply}
        mentionTargets={mentionTargets}
        agentSkills={agentSkills}
        onMentionOpen={onMentionOpen}
        onSlashOpen={onSlashOpen}
        hiddenSlashActions={!startSideChat ? GROUP_HIDDEN_SLASH_ACTIONS : undefined}
        onSlashAction={handleSlashAction}
      />
    </div>
  );
});
