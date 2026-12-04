import { Trans, useLingui } from "@lingui/react/macro";
import type {
  Bot,
  BotAvatarSet,
  ComputerMode,
  KoalaAppearance,
  ModelCatalogEntry,
  ReplyMode,
  ThinkingLevel,
} from "@rakazo/contracts";
import { BOT_NAME_MAX_LENGTH, isBuiltinToolName, resolveBotAvatarSet } from "@rakazo/contracts";
import { botModelKey, botModelState } from "@rakazo/core";
import { localizeModelEntry } from "@rakazo/i18n/model-provider";
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  Input,
  SectionHeading,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, MoreHorizontal, Plus, X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Suspense, useEffect, useId, useRef, useState } from "react";
import { BotEmailAddressField } from "../../../components/BotEmailAddressField";
import { ComputerHomeVersions } from "../../../components/computers/ComputerHomeVersions";
import { LoginBotSettings } from "../../../components/credential-providers/LoginBotSettings";
import { ErrorBoundary, SectionLoadFailed } from "../../../components/ErrorBoundary";
import { KoalaAccessEntry, koalaAccessBotSettings } from "../../../components/koala-access-panel";
import { PagesList } from "../../../components/pages/PagesList";
import { botProfilePatch } from "../../../lib/bots/bot-profile-patch";
import { composerDraftKey, offerComposerText } from "../../../lib/composer/composer-draft";
import { lazyComponent } from "../../../lib/platform/preload-recovery";
import { useSpaceQueries } from "../../../lib/query/query";
import { errorText } from "../../../lib/query/user-error";
import { ROUTINE_PREVIEW_COUNT, RoutineList } from "../../routines/RoutineList";
import {
  KOALA_CARD_PREVIEWS,
  KoalaCardBack,
  KoalaCardName,
  KoalaCardRows,
  useKoalaCardKoala,
} from "../koala-card";
import { useKoalaCardHome } from "../koala-card-home";
import {
  KoalaChecksTab,
  KoalaChecksTabLabel,
  koalaComputersOff,
  koalaPanelTabsClass,
} from "../koala-check-tab";
import { KoalaHead } from "../koala-look";
import { KoalaNameHint } from "../koala-name-sheet";
import { AvatarStudioPopover } from "./avatar-studio-popover";
import {
  DescriptionGroup,
  ModelRow,
  PanelSection,
  SettingsCard,
  SwitchRow,
  ToolsGroup,
  VoiceRow,
} from "./bot-settings-sections";
import { InstructionSettings } from "./instruction-settings";

const ScratchpadSection = lazyComponent(() =>
  import("../../space/ScratchpadSection").then((module) => module.ScratchpadSection),
);

const KnowledgeSection = lazyComponent(() =>
  import("../../space/KnowledgeSection").then((module) => module.KnowledgeSection),
);

/** The fields saved together as soon as one changes, in the order their saved snapshot keeps them. */
function advancedValues(bot: Bot) {
  return [
    botModelKey(bot),
    bot.thinkingLevel ?? "",
    bot.computerMode,
    bot.autoSpeak,
    bot.voiceId ?? "",
  ] as const;
}

/** The panel itself, or one of its whole lists. */
export type BotPanelView = "settings" | "routines" | "pages" | "checks" | "computer";

/**
 * A bot's panel: its profile, then its computer, routines and pages, then its settings, with the
 * rarely changed ones folded away.
 */
export const BotSettings = koalaAccessBotSettings(BotManagementSettings);
function BotManagementSettings({
  bot,
  view = "settings",
  onViewChange,
  onClose,
  computer,
  routines,
  onSave,
  onExport,
  onClear,
  focusModel = 0,
}: {
  bot: Bot;
  view?: BotPanelView;
  onViewChange?: (view: BotPanelView) => void;
  onClose?: () => void;
  computer?: ReactNode;
  routines?: Omit<ComponentProps<typeof RoutineList>, "preview">;
  focusModel?: number;
  onSave: (patch: {
    name?: string;
    description?: string;
    instructions?: string;
    color?: string;
    avatarSet?: BotAvatarSet;
    koalaAppearance?: KoalaAppearance;
    /** Koala fork, nome e ruolo: the role beside the name. */
    koalaRole?: string;
    notifyOnFinish?: boolean;
    computerMode?: ComputerMode;
    autoSpeak?: boolean;
    fleetManagement?: boolean;
    crossSpaceCommunication?: boolean;
    dailyCheckIns?: boolean;
    replyMode?: ReplyMode;
    voiceId?: string | null;
    modelProvider?: string | null;
    modelId?: string | null;
    thinkingLevel?: ThinkingLevel | null;
    disabledBuiltinTools?: string[];
  }) => Promise<void>;
  onExport: () => Promise<void>;
  onClear: () => void;
}) {
  const { t } = useLingui();
  const ids = useId();
  const modelRef = useRef<HTMLDivElement>(null);
  // A model deep link focuses the card's «Modello» row (Koala: no fold to open any more; the
  // flag still waits for the card's home to be shown).
  const modelFocusPending = useRef(false);
  useEffect(() => {
    if (focusModel && view === "settings") {
      modelFocusPending.current = true;
      setSettingsOpen(true);
    }
  }, [view, focusModel]);
  const [name, setName] = useState(bot.name);
  const savedNameRef = useRef(bot.name);
  const [description, setDescription] = useState(bot.description);
  // A roster refresh can skip replacing bots while a reorder is in flight, so
  // this prop keeps the description from when the panel opened. Later saves
  // compare against the description last saved here; otherwise a model or
  // voice change treats that stale text as an edit and overwrites instructions.
  const savedDescriptionRef = useRef(bot.description ?? "");
  const [color, setColor] = useState(bot.color);
  const [koalaAppearance, setKoalaAppearance] = useState(bot.koalaAppearance);
  const [avatarSet, setAvatarSet] = useState(() => resolveBotAvatarSet(bot.avatarSet));
  const [notifyOnFinish, setNotifyOnFinish] = useState(bot.notifyOnFinish ?? true);
  const acceptedAutomatic = useRef({
    color: bot.color,
    avatarSet: resolveBotAvatarSet(bot.avatarSet),
    notifyOnFinish: bot.notifyOnFinish ?? true,
  });
  const automaticRevision = useRef({ color: 0, avatarSet: 0, notifyOnFinish: 0 });
  const [computerMode, setComputerMode] = useState(bot.computerMode);
  const [autoSpeak, setAutoSpeak] = useState(bot.autoSpeak);
  const [crossSpaceCommunication, setCrossSpaceCommunication] = useState(
    bot.crossSpaceCommunication ?? true,
  );
  useEffect(
    () => setCrossSpaceCommunication(bot.crossSpaceCommunication ?? true),
    [bot.crossSpaceCommunication],
  );
  const [dailyCheckIns, setDailyCheckIns] = useState(bot.dailyCheckIns ?? true);
  useEffect(() => setDailyCheckIns(bot.dailyCheckIns ?? true), [bot.dailyCheckIns]);
  const [fleetManagement, setFleetManagement] = useState(bot.fleetManagement);
  useEffect(() => setFleetManagement(bot.fleetManagement), [bot.fleetManagement]);
  const [replyMode, setReplyMode] = useState(bot.replyMode);
  useEffect(() => setReplyMode(bot.replyMode), [bot.replyMode]);
  // A setting this panel no longer offers still shows while the bot has it changed from the
  // default, so it can be put back. Decided once, so the row stays to undo a change.
  const changedNow = {
    readAloud: bot.autoSpeak || Boolean(bot.voiceId),
    dailyCheckIns: bot.dailyCheckIns === false,
    crossSpaceCommunication: bot.crossSpaceCommunication === false,
    fleetManagement: !bot.fleetManagement,
    tools: (bot.disabledBuiltinTools ?? []).length > 0,
    replyMode: bot.replyMode === "messages",
  };
  // Once shown, a row stays, so newer bot data can reveal one but never hide one mid-edit.
  const [changedBefore, setChangedBefore] = useState(changedNow);
  const changed = {
    readAloud: changedBefore.readAloud || changedNow.readAloud,
    dailyCheckIns: changedBefore.dailyCheckIns || changedNow.dailyCheckIns,
    crossSpaceCommunication:
      changedBefore.crossSpaceCommunication || changedNow.crossSpaceCommunication,
    fleetManagement: changedBefore.fleetManagement || changedNow.fleetManagement,
    tools: changedBefore.tools || changedNow.tools,
    replyMode: changedBefore.replyMode || changedNow.replyMode,
  };
  if (
    Object.entries(changed).some(([key, on]) => on !== changedBefore[key as keyof typeof changed])
  )
    setChangedBefore(changed);
  const [settingsOpen, setSettingsOpen] = useState(false);
  useEffect(() => {
    if (!settingsOpen || !modelFocusPending.current) return;
    modelFocusPending.current = false;
    modelRef.current?.scrollIntoView?.({ block: "nearest" });
    modelRef.current?.querySelector<HTMLElement>('[id$="-model"]')?.focus();
  }, [settingsOpen, view, focusModel]);
  const [claimingEmail, setClaimingEmail] = useState(false);
  const [voiceId, setVoiceId] = useState(bot.voiceId ?? "");
  const [modelKey, setModelKey] = useState(botModelKey(bot));
  const [thinkingLevel, setThinkingLevel] = useState(bot.thinkingLevel ?? "");
  const [disabledBuiltinTools, setDisabledBuiltinTools] = useState<string[]>(
    bot.disabledBuiltinTools ?? [],
  );
  // The list on screen is updated before the save returns. This stays on the
  // last list the server accepted so a rejection can undo that preview.
  const persistedDisabledToolsRef = useRef(disabledBuiltinTools);
  const serverDisabledToolsRef = useRef(disabledBuiltinTools);
  const pendingSavesRef = useRef(0);
  useEffect(() => {
    const next = bot.disabledBuiltinTools ?? [];
    if (serverDisabledToolsRef.current === next) return;
    serverDisabledToolsRef.current = next;
    persistedDisabledToolsRef.current = next;
    if (pendingSavesRef.current === 0) setDisabledBuiltinTools(next);
  }, [bot.disabledBuiltinTools]);
  // Shared with the model and voice settings, so a revisit paints at once and refreshes behind.
  const queries = useSpaceQueries();
  const refresh = { refetchOnMount: "always" } as const;
  const voices = useQuery({ ...queries.voice.voices.queryOptions({ input: {} }), ...refresh }).data;
  const credentialsQuery = useQuery({ ...queries.models.credentials.queryOptions(), ...refresh });
  const catalogQuery = useQuery({ ...queries.models.list.queryOptions(), ...refresh });
  const meQuery = useQuery({ ...queries.me.queryOptions(), ...refresh });
  const credentials = credentialsQuery.data ?? NO_CREDENTIALS;
  const catalog = catalogQuery.data ?? NO_CATALOG;
  const me = meQuery.data ?? null;
  // A failed catalog load must not clear an existing thinkingLevel override on save.
  const modelMetaReady =
    credentialsQuery.data !== undefined &&
    catalogQuery.data !== undefined &&
    meQuery.data !== undefined;
  const [saving, setSaving] = useState(false);
  const [savedAdvanced, setSavedAdvanced] = useState(() => JSON.stringify(advancedValues(bot)));
  const advancedSnapshot = JSON.stringify([
    modelKey,
    thinkingLevel,
    computerMode,
    autoSpeak,
    voiceId,
  ]);
  const [error, setError] = useState<string | null>(null);
  const saveQueueRef = useRef(Promise.resolve());
  const executeSaveRef = useRef<
    (
      patchOverrides?: {
        name?: string;
        description?: string;
        color?: string;
        avatarSet?: BotAvatarSet;
        koalaAppearance?: KoalaAppearance;
        notifyOnFinish?: boolean;
        fleetManagement?: boolean;
        crossSpaceCommunication?: boolean;
        dailyCheckIns?: boolean;
        replyMode?: ReplyMode;
        disabledBuiltinTools?: string[];
        baseDisabledBuiltinTools?: string[];
      },
      revisions?: { color: number; avatarSet: number; notifyOnFinish: number },
    ) => Promise<void>
  >(async () => undefined);
  // The panel can open on a cached bot. When a newer copy arrives, every field not edited since
  // follows it, so a later save does not send the cached values back over it. A copy that is not
  // newer (a roster read from before a save) is ignored.
  const shownBotRef = useRef(bot);
  useEffect(() => {
    if (bot.updatedAt <= shownBotRef.current.updatedAt) return;
    shownBotRef.current = bot;
    setKoalaAppearance(bot.koalaAppearance);
    if (name.trim() === savedNameRef.current.trim()) setName(bot.name);
    savedNameRef.current = bot.name;
    if (description.trim() === savedDescriptionRef.current) setDescription(bot.description);
    savedDescriptionRef.current = bot.description ?? "";
    const accepted = acceptedAutomatic.current;
    const nextNotify = bot.notifyOnFinish ?? true;
    if (color === accepted.color) setColor(bot.color);
    const nextAvatarSet = resolveBotAvatarSet(bot.avatarSet);
    if (avatarSet === accepted.avatarSet) setAvatarSet(nextAvatarSet);
    if (notifyOnFinish === accepted.notifyOnFinish) setNotifyOnFinish(nextNotify);
    acceptedAutomatic.current = {
      color: bot.color,
      avatarSet: nextAvatarSet,
      notifyOnFinish: nextNotify,
    };
    const saved = JSON.parse(savedAdvanced) as unknown[];
    const next = advancedValues(bot);
    if (modelKey === saved[0]) setModelKey(next[0]);
    if (thinkingLevel === saved[1]) setThinkingLevel(next[1]);
    if (computerMode === saved[2]) setComputerMode(next[2]);
    if (autoSpeak === saved[3]) setAutoSpeak(next[3]);
    if (voiceId === saved[4]) setVoiceId(next[4]);
    setSavedAdvanced(JSON.stringify(next));
  }, [bot]);

  const {
    selectedModel,
    shownKey,
    choices: modelChoices,
    thinkingLevels: thinkingOptions,
    defaultThinkingLevel,
    savedModelKey,
    savedThinkingLevel,
  } = botModelState({
    credentials,
    catalog: catalog.map(localizeModelEntry),
    me,
    modelKey,
    spaceDefaultLabel: t`Space default`,
    // Koala fork: a saved model Koala Gateway no longer admits, or no connection offers.
    unavailableLabel: (model) => t`${model} (unavailable)`,
  });

  async function executeSave(
    patchOverrides?: {
      name?: string;
      description?: string;
      color?: string;
      avatarSet?: BotAvatarSet;
      koalaAppearance?: KoalaAppearance;
      notifyOnFinish?: boolean;
      fleetManagement?: boolean;
      crossSpaceCommunication?: boolean;
      dailyCheckIns?: boolean;
      replyMode?: ReplyMode;
      disabledBuiltinTools?: string[];
      baseDisabledBuiltinTools?: string[];
    },
    revisions?: { color: number; avatarSet: number; notifyOnFinish: number },
  ) {
    try {
      setSaving(true);
      setError(null);
      if (patchOverrides?.koalaAppearance) {
        await onSave({
          color: patchOverrides.color,
          koalaAppearance: patchOverrides.koalaAppearance,
        });
        setKoalaAppearance(patchOverrides.koalaAppearance);
        if (patchOverrides.color !== undefined) {
          setColor(patchOverrides.color);
          acceptedAutomatic.current.color = patchOverrides.color;
        }
        return;
      }
      if (patchOverrides?.crossSpaceCommunication !== undefined) {
        await onSave({ crossSpaceCommunication: patchOverrides.crossSpaceCommunication });
        return;
      }
      if (patchOverrides?.dailyCheckIns !== undefined) {
        await onSave({ dailyCheckIns: patchOverrides.dailyCheckIns });
        return;
      }
      if (patchOverrides?.fleetManagement !== undefined) {
        await onSave({ fleetManagement: patchOverrides.fleetManagement });
        return;
      }
      if (patchOverrides?.replyMode !== undefined) {
        await onSave({ replyMode: patchOverrides.replyMode });
        return;
      }
      const selected = selectedModel;
      const nextName = (patchOverrides?.name !== undefined ? patchOverrides.name : name).trim();
      const nextDescription = (
        patchOverrides?.description !== undefined ? patchOverrides.description : description
      ).trim();
      const nextColor = patchOverrides?.color !== undefined ? patchOverrides.color : color;
      const nextAvatarSet = patchOverrides?.avatarSet ?? avatarSet;
      const nextNotify =
        patchOverrides?.notifyOnFinish !== undefined
          ? patchOverrides.notifyOnFinish
          : notifyOnFinish;

      if (nextName) setName(nextName);
      setDescription(nextDescription);
      const patch = {
        ...(nextName && nextName !== savedNameRef.current.trim() ? { name: nextName } : {}),
        // Keep untouched profile fields off the wire.
        ...botProfilePatch(savedDescriptionRef.current, nextDescription),
        // Unchanged color stays off the wire so a legacy named value cannot fail a name save.
        ...(nextColor !== acceptedAutomatic.current.color ? { color: nextColor } : {}),
        ...(patchOverrides?.avatarSet !== undefined ||
        nextAvatarSet !== acceptedAutomatic.current.avatarSet
          ? { avatarSet: nextAvatarSet }
          : {}),
        notifyOnFinish: nextNotify,
        computerMode,
        autoSpeak,
        voiceId: voiceId || null,
        modelProvider: selected?.provider ?? null,
        modelId: selected?.modelId ?? null,
        modelCredentialId: selected?.credentialId ?? null,
        ...(modelMetaReady &&
        (thinkingOptions.length > 0 ||
          (selected?.provider ?? null) !== bot.modelProvider ||
          (selected?.modelId ?? null) !== bot.modelId ||
          (selected?.credentialId ?? null) !== (bot.modelCredentialId ?? null))
          ? {
              thinkingLevel: thinkingOptions.length
                ? ((thinkingLevel || null) as ThinkingLevel | null)
                : null,
            }
          : {}),
      };
      const requestedTools = patchOverrides?.disabledBuiltinTools;
      const baseTools = patchOverrides?.baseDisabledBuiltinTools ?? [];
      // Preserve this edit's additions/removals against any refreshed server list.
      // Retry if a refresh arrives while the request is in flight.
      for (;;) {
        const serverTools = serverDisabledToolsRef.current;
        const nextTools =
          requestedTools === undefined
            ? undefined
            : [
                ...persistedDisabledToolsRef.current.filter(
                  (name) => !baseTools.includes(name) || requestedTools.includes(name),
                ),
                ...requestedTools.filter(
                  (name) =>
                    !baseTools.includes(name) && !persistedDisabledToolsRef.current.includes(name),
                ),
              ];
        // Unrelated saves omit the list, preserving changes from other sessions.
        await onSave({
          ...patch,
          ...(nextTools !== undefined ? { disabledBuiltinTools: nextTools } : {}),
        });
        if (nextTools === undefined) break;
        if (
          serverTools !== serverDisabledToolsRef.current &&
          !sameStringList(nextTools, serverDisabledToolsRef.current)
        )
          continue;
        persistedDisabledToolsRef.current = nextTools;
        break;
      }
      acceptedAutomatic.current = {
        color: nextColor,
        avatarSet: nextAvatarSet,
        notifyOnFinish: nextNotify,
      };
      if (nextName) savedNameRef.current = nextName;
      savedDescriptionRef.current = nextDescription;
      setSavedAdvanced(JSON.stringify([modelKey, thinkingLevel, computerMode, autoSpeak, voiceId]));
    } catch (err) {
      if (
        patchOverrides?.color !== undefined &&
        revisions?.color === automaticRevision.current.color
      )
        setColor(acceptedAutomatic.current.color);
      if (
        patchOverrides?.avatarSet !== undefined &&
        revisions?.avatarSet === automaticRevision.current.avatarSet
      )
        setAvatarSet(acceptedAutomatic.current.avatarSet);
      if (
        patchOverrides?.notifyOnFinish !== undefined &&
        revisions?.notifyOnFinish === automaticRevision.current.notifyOnFinish
      )
        setNotifyOnFinish(acceptedAutomatic.current.notifyOnFinish);
      if (patchOverrides?.crossSpaceCommunication !== undefined)
        setCrossSpaceCommunication(!patchOverrides.crossSpaceCommunication);
      if (patchOverrides?.dailyCheckIns !== undefined)
        setDailyCheckIns(!patchOverrides.dailyCheckIns);
      if (patchOverrides?.fleetManagement !== undefined)
        setFleetManagement(!patchOverrides.fleetManagement);
      if (patchOverrides?.replyMode !== undefined)
        setReplyMode(patchOverrides.replyMode === "messages" ? "chat" : "messages");
      // A refused model, computer or voice change goes back to what the server still holds.
      if (!patchOverrides) {
        const saved = JSON.parse(savedAdvanced) as ReturnType<typeof advancedValues>;
        setModelKey(saved[0]);
        setThinkingLevel(saved[1]);
        setComputerMode(saved[2]);
        setAutoSpeak(saved[3]);
        setVoiceId(saved[4]);
      }
      setError(errorText(err, t`Could not save`));
      if (patchOverrides?.koalaAppearance) throw err;
    } finally {
      pendingSavesRef.current -= 1;
      if (pendingSavesRef.current === 0) {
        setDisabledBuiltinTools([...persistedDisabledToolsRef.current]);
      }
      setSaving(pendingSavesRef.current > 0);
    }
  }
  executeSaveRef.current = executeSave;

  function disableBuiltinTool(raw: string) {
    const name = raw.trim();
    if (!name) return;
    if (!isBuiltinToolName(name)) return;
    setError(null);
    if (disabledBuiltinTools.includes(name)) return;
    const next = [...disabledBuiltinTools, name];
    setDisabledBuiltinTools(next);
    void enqueueSave({ disabledBuiltinTools: next });
  }

  function enqueueSave(patchOverrides?: {
    name?: string;
    description?: string;
    color?: string;
    avatarSet?: BotAvatarSet;
    koalaAppearance?: KoalaAppearance;
    notifyOnFinish?: boolean;
    fleetManagement?: boolean;
    crossSpaceCommunication?: boolean;
    dailyCheckIns?: boolean;
    replyMode?: ReplyMode;
    disabledBuiltinTools?: string[];
  }) {
    // Serialize full-object auto-saves so an older in-flight request cannot
    // finish after a newer one and clobber fields. Always call through a ref so
    // queued work reads the latest field values, not a stale render closure.
    pendingSavesRef.current += 1;
    if (patchOverrides?.color !== undefined) automaticRevision.current.color += 1;
    if (patchOverrides?.avatarSet !== undefined) automaticRevision.current.avatarSet += 1;
    if (patchOverrides?.notifyOnFinish !== undefined) automaticRevision.current.notifyOnFinish += 1;
    const revisions = { ...automaticRevision.current };
    const queuedPatch =
      patchOverrides?.disabledBuiltinTools === undefined
        ? patchOverrides
        : {
            ...patchOverrides,
            baseDisabledBuiltinTools: [...persistedDisabledToolsRef.current],
          };
    saveQueueRef.current = saveQueueRef.current
      .catch(() => undefined)
      .then(() => executeSaveRef.current(queuedPatch, revisions));
    return saveQueueRef.current;
  }

  // The model, thinking level, computer and voice save as soon as one of them changes.
  useEffect(() => {
    if (advancedSnapshot !== savedAdvanced) void enqueueSave();
  }, [advancedSnapshot]);

  const email = useQuery(queries.bots.emailAddress.queryOptions({ input: { botId: bot.id } })).data;
  const canGenerateAvatar = useQuery(queries.botAvatars.generation.queryOptions()).data?.available;
  const askForPictures = () => {
    offerComposerText(
      composerDraftKey({ botId: bot.id }),
      t`Make four options for your profile picture, all at once, and show them to me. Base them on what you do. When I pick one, set it as your picture.`,
    );
    onClose?.();
  };
  const routineCount = routines?.routines.length ?? 0;
  const koalaCardKoala = useKoalaCardKoala();
  useKoalaCardHome(view, onViewChange);
  const headerButtons = (
    <Button
      variant="ghost"
      size="icon"
      className="text-muted-foreground"
      data-koala-glass="round"
      aria-label={t`Close panel`}
      onClick={onClose}
    >
      <X className="size-4.5" strokeWidth={1.75} />
    </Button>
  );

  // Koala: one head for every view of the panel (close, the agent's name once, the menu), as on
  // the chat and on Memoria. The name stays editable in place.
  const moreMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="floating"
            size="icon"
            className="text-muted-foreground"
            data-koala-glass="round"
            aria-label={t`More actions`}
          />
        }
      >
        <MoreHorizontal size={16} strokeWidth={1.8} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {email && !email.address && !claimingEmail ? (
          <DropdownMenuItem
            onClick={() => {
              setClaimingEmail(true);
              // The address field lives on «Avanzate».
              onViewChange?.("settings");
            }}
          >
            <Trans>Get an email address</Trans>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          onClick={() => {
            setError(null);
            onExport().catch((err: unknown) => setError(errorText(err)));
          }}
        >
          <Trans>Export</Trans>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={onClear}>
          <Trans>Clear conversation</Trans>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  // Koala fork, nome dalla scheda (22/11/2026): the name sheet saves by itself, so that a refusal
  // is shown in the sheet; the panel's own copy of the name follows, and later saves leave it.
  async function renameFromSheet(value: string) {
    await onSave({ name: value });
    setName(value);
    savedNameRef.current = value;
  }
  const nameField = (
    <InlineProfileField
      label={t`Name`}
      editLabel={t`Edit name`}
      value={name}
      maxLength={BOT_NAME_MAX_LENGTH}
      className="koala-head-title"
      onCommit={(value) => {
        if (!value.trim()) return;
        setName(value.trim());
        void enqueueSave({ name: value });
      }}
    />
  );

  return (
    <div data-testid="bot-settings" data-koala-card-view={view === "settings" ? "home" : "inner"}>
      {/* Koala: the card's home (the «settings» view) shows the name under the koala; an inner
          view shows it in the head, with a key that goes back to the home. */}
      <KoalaHead
        start={
          view === "settings" ? (
            headerButtons
          ) : (
            // Koala, comparison v3 point B: an inner page has one way back, and its own title.
            <span data-koala-card-keys="">
              <KoalaCardBack onBack={() => onViewChange?.("settings")} />
              {(view === "computer" || view === "checks") && headerButtons}
            </span>
          )
        }
        title={
          view === "settings" ? null : (
            <span data-koala-card-view-title="">
              {view === "computer" ? (
                t`Computer`
              ) : view === "routines" ? (
                t`Routines`
              ) : view === "pages" ? (
                t`Pages`
              ) : (
                <KoalaChecksTabLabel botId={bot.id} />
              )}
            </span>
          )
        }
        end={moreMenu}
      />
      <Tabs
        data-koala-card-tabs=""
        value={view}
        onValueChange={(next) => onViewChange?.(next as BotPanelView)}
      >
        <TabsList data-koala-card-rows="" className={koalaPanelTabsClass(computer)}>
          <TabsTrigger value="computer">
            <Trans>Computer</Trans>
          </TabsTrigger>
          <TabsTrigger value="routines">
            <Trans context="Koala agent panel tab">Routines</Trans>
          </TabsTrigger>
          <TabsTrigger value="pages">
            <Trans>Pages</Trans>
          </TabsTrigger>
          <TabsTrigger value="checks">
            <KoalaChecksTabLabel botId={bot.id} />
          </TabsTrigger>
          <TabsTrigger value="settings">
            <Trans>Advanced</Trans>
          </TabsTrigger>
        </TabsList>
        <TabsContent value={view} keepMounted>
          {/* Koala: «Chi può usarlo» keeps one place, right under the tabs; on «Avanzate» it
              stands under the koala, where the original draws it. */}
          {view !== "settings" ? <KoalaAccessEntry bar /> : null}
          {/* The «…» menu is on every tab: what it reports must be seen on every tab too. */}
          {error && view !== "settings" ? (
            <p role="alert" className="mb-3 text-body-sm text-destructive">
              {error}
            </p>
          ) : null}
          {view === "checks" ? <KoalaChecksTab botId={bot.id} botName={name} /> : null}
          {view === "computer" ? computer : null}
          {view === "routines" && routines ? <RoutineList {...routines} /> : null}
          {view === "pages" ? <PagesList botId={bot.id} /> : null}
          {/* Stays mounted so drafts and the open sections survive a visit to a whole list. */}
          <div data-koala-card-home="" hidden={view !== "settings"}>
            <div
              data-testid="bot-profile-header"
              data-koala-card-head=""
              className="flex flex-col items-center pb-5 text-center"
            >
              <div className="flex justify-center pb-4">
                <AvatarStudioPopover
                  value={color}
                  name={name}
                  koalaAppearance={koalaAppearance}
                  identity={bot.id}
                  status={bot.status}
                  size={koalaCardKoala}
                  avatarSet={avatarSet}
                  onChange={(newColor, nextAvatarSet, nextAppearance) => {
                    if (nextAppearance)
                      return enqueueSave({ color: newColor, koalaAppearance: nextAppearance });
                    setColor(newColor);
                    if (nextAvatarSet !== undefined) setAvatarSet(nextAvatarSet);
                    void enqueueSave({
                      color: newColor,
                      ...(nextAvatarSet !== undefined ? { avatarSet: nextAvatarSet } : {}),
                    });
                  }}
                />
              </div>
              {view === "settings" ? (
                <KoalaCardName
                  name={nameField}
                  duty={description}
                  role={bot.koalaRole}
                  status={bot.status}
                  hint={
                    <KoalaNameHint
                      bot={{ id: bot.id, name, koalaRole: bot.koalaRole }}
                      onName={renameFromSheet}
                    />
                  }
                  onEdit={() => {
                    setSettingsOpen(true);
                    requestAnimationFrame(() =>
                      document
                        .getElementById(`${ids}-settings`)
                        ?.scrollIntoView?.({ block: "start", behavior: "smooth" }),
                    );
                  }}
                />
              ) : null}
              {email && (email.address || claimingEmail) ? (
                <div data-testid="bot-email" className="mt-2 w-full max-w-sm text-left">
                  <BotEmailAddressField
                    bot={{ id: bot.id, name }}
                    domain={email.domain}
                    address={email.address}
                  />
                </div>
              ) : null}
            </div>
            {/* Koala: the card's groups of rows. Each row opens what the panel already has. */}
            {view === "settings" ? (
              <KoalaCardRows
                // The name as the card shows it now: a rename is seen before the list is read again.
                bot={{ ...bot, name }}
                onRole={(koalaRole) => onSave({ koalaRole })}
                onName={renameFromSheet}
                computer={computer && !koalaComputersOff(computer) ? computer : null}
                routinesActive={
                  routines
                    ? routines.routines.filter((routine) => routine.active).length
                    : undefined
                }
                checksLabel={<KoalaChecksTabLabel botId={bot.id} />}
                notify={notifyOnFinish}
                onNotify={(checked) => {
                  setNotifyOnFinish(checked);
                  void enqueueSave({ notifyOnFinish: checked });
                }}
                onView={(next) => onViewChange?.(next)}
                // Koala, comparison v3 point A: the model is chosen here, once, from the row of
                // «Come lavora»; the settings below no longer repeat it.
                modelControl={
                  <ModelRow
                    ids={ids}
                    containerRef={modelRef}
                    choices={modelChoices}
                    value={shownKey}
                    onModelChange={(key) => {
                      setModelKey(savedModelKey(key));
                      setThinkingLevel("");
                    }}
                    thinkingOptions={thinkingOptions}
                    thinkingLevel={(thinkingLevel || defaultThinkingLevel) as ThinkingLevel}
                    onThinkingLevelChange={(level) =>
                      setThinkingLevel(savedThinkingLevel(level as ThinkingLevel) ?? "")
                    }
                  />
                }
                onLeave={() => onClose?.()}
              />
            ) : null}
            {/* Koala: with computers off on the server the card has no Computer row; the
                original's notice (and its «Check again») stays in the card, where the panel
                drew it. */}
            {computer && koalaComputersOff(computer) ? (
              <div data-koala-card-computer-off="">
                <PanelSection label={<Trans>Computer</Trans>}>{computer}</PanelSection>
              </div>
            ) : null}
            {/* Koala: the card's rows open the whole views; the previews are not drawn. */}
            {KOALA_CARD_PREVIEWS ? (
              <div data-koala-card-previews="" className="space-y-6">
                {computer ? (
                  <PanelSection label={<Trans>Computer</Trans>}>{computer}</PanelSection>
                ) : null}
                {routines ? (
                  <PanelSection
                    label={
                      routineCount > ROUTINE_PREVIEW_COUNT ? (
                        <button
                          type="button"
                          onClick={() => onViewChange?.("routines")}
                          className="flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Trans>Routines</Trans>
                          <ChevronRight aria-hidden="true" className="size-3.5 rtl:rotate-180" />
                        </button>
                      ) : (
                        <Trans>Routines</Trans>
                      )
                    }
                    action={
                      routineCount > 0 ? (
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          data-testid="routine-create-button"
                          aria-label={t`Create routine`}
                          onClick={routines.onCreate}
                        >
                          <Plus className="size-4" />
                        </Button>
                      ) : null
                    }
                  >
                    <RoutineList {...routines} preview />
                  </PanelSection>
                ) : null}
                <PagesList botId={bot.id} preview={{ onOpenAll: () => onViewChange?.("pages") }} />
              </div>
            ) : null}
            <ErrorBoundary fallback={<SectionLoadFailed />}>
              <Suspense fallback={null}>
                <ScratchpadSection botId={bot.id} />
              </Suspense>
            </ErrorBoundary>
            {/* Koala, comparison v3 point A: no «Settings» row to unfold. The model and the
                notifications are the card's own rows; what is left shows as white groups. */}
            <div className="mt-6" data-testid="bot-settings-advanced" data-koala-card-settings="">
              <div id={`${ids}-settings`} className="space-y-6 pt-3">
                <SettingsCard>
                  <SwitchRow
                    id={`${ids}-own-computer`}
                    label={<Trans>Own computer</Trans>}
                    checked={computerMode === "dedicated"}
                    disabled={saving}
                    onChange={(checked) => setComputerMode(checked ? "dedicated" : "team")}
                  />
                  {!computer || !koalaComputersOff(computer) ? (
                    <ComputerHomeVersions botId={bot.id} />
                  ) : null}
                  {changed.readAloud ? (
                    <SwitchRow
                      id={`${ids}-auto-speak`}
                      label={<Trans>Read replies aloud</Trans>}
                      checked={autoSpeak}
                      onChange={setAutoSpeak}
                    />
                  ) : null}
                  {changed.readAloud && voices?.length ? (
                    <VoiceRow
                      ids={ids}
                      voices={voices}
                      voiceId={voiceId}
                      onVoiceIdChange={setVoiceId}
                    />
                  ) : null}
                  {changed.dailyCheckIns ? (
                    <SwitchRow
                      id={`${ids}-daily-check-ins`}
                      label={<Trans>Daily check-ins on unfinished work</Trans>}
                      checked={dailyCheckIns}
                      disabled={saving}
                      onChange={(checked) => {
                        setDailyCheckIns(checked);
                        void enqueueSave({ dailyCheckIns: checked });
                      }}
                    />
                  ) : null}
                  {changed.crossSpaceCommunication ? (
                    <SwitchRow
                      id={`${ids}-cross-space`}
                      label={<Trans>Allow cross-space bot communication</Trans>}
                      checked={crossSpaceCommunication}
                      disabled={saving}
                      onChange={(checked) => {
                        setCrossSpaceCommunication(checked);
                        void enqueueSave({ crossSpaceCommunication: checked });
                      }}
                    />
                  ) : null}
                  {changed.fleetManagement ? (
                    <SwitchRow
                      id={`${ids}-fleet-management`}
                      label={<Trans>Manage other bots</Trans>}
                      checked={fleetManagement}
                      disabled={saving}
                      onChange={(checked) => {
                        setFleetManagement(checked);
                        void enqueueSave({ fleetManagement: checked });
                      }}
                    />
                  ) : null}
                </SettingsCard>
                <InstructionSettings key={bot.id} bot={bot} />
                <ErrorBoundary fallback={<SectionLoadFailed />}>
                  <Suspense fallback={null}>
                    <KnowledgeSection botId={bot.id} />
                  </Suspense>
                </ErrorBoundary>
                <DescriptionGroup
                  ids={ids}
                  description={description}
                  onDescriptionChange={setDescription}
                  onCommit={() => void enqueueSave()}
                />
                {changed.tools || meQuery.data?.installationDisabledBuiltinTools?.length ? (
                  <ToolsGroup
                    ids={ids}
                    disabledBuiltinTools={disabledBuiltinTools}
                    installationDisabledBuiltinTools={
                      meQuery.data?.installationDisabledBuiltinTools
                    }
                    johnnyEnabled={meQuery.data?.koalaJohnnyEnabled === true}
                    onDisable={disableBuiltinTool}
                    onEnable={(toolName) => {
                      const next = disabledBuiltinTools.filter((entry) => entry !== toolName);
                      setDisabledBuiltinTools(next);
                      void enqueueSave({ disabledBuiltinTools: next });
                    }}
                  />
                ) : null}
              </div>
            </div>
            {error ? <p className="mt-2 text-body-sm text-destructive">{error}</p> : null}
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}

const NO_CREDENTIALS: never[] = [];
const NO_CATALOG: ModelCatalogEntry[] = [];

function sameStringList(left: readonly string[], right: readonly string[]) {
  return left.length === right.length && left.every((entry, index) => entry === right[index]);
}

function InlineProfileField({
  label,
  editLabel,
  value,
  maxLength,
  className,
  onCommit,
}: {
  label: string;
  editLabel: string;
  value: string;
  maxLength: number;
  className: string;
  onCommit: (value: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const cancelled = useRef(false);
  function commit() {
    if (cancelled.current) return;
    setEditing(false);
    if (draft.trim() !== value.trim()) onCommit(draft);
  }
  return editing ? (
    <Input
      autoFocus
      aria-label={label}
      value={draft}
      maxLength={maxLength}
      className={`h-auto border-transparent bg-transparent p-0 text-center shadow-none ${className}`}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing || event.keyCode === 229) {
          if (event.key === "Escape") event.stopPropagation();
          return;
        }
        if (event.key === "Enter") {
          event.preventDefault();
          commit();
        }
        if (event.key === "Escape") {
          cancelled.current = true;
          setEditing(false);
        }
      }}
    />
  ) : (
    <button
      type="button"
      aria-label={editLabel}
      className={`min-w-0 max-w-full cursor-text break-words rounded px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
      onClick={() => {
        cancelled.current = false;
        setDraft(value);
        setEditing(true);
      }}
    >
      {value}
    </button>
  );
}
