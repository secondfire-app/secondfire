import { useLingui } from "@lingui/react/macro";
import type {
  ChatModelOption,
  ChatModelTarget,
  ChatModelView,
  ModelRoleChoice,
  ThinkingLevel,
} from "@rakazo/contracts";
import { Button, Popover, PopoverContent, Sheet, SheetContent, SheetTitle } from "@rakazo/ui-web";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { thinkingLevelLabel } from "../../lib/models/model-catalog";
import { useMedia } from "../../lib/pages/pages";
import { useQueryUserId, useSpaceQueries } from "../../lib/query/query";
import { useSpaceRpc } from "../../lib/query/space-rpc";
import { setKoalaModelDoor, useKoalaModelAnchor } from "./koala-chat-model-door";
import { useKoalaComposerSpace } from "./koala-composer-space";
import { koalaModelGroup } from "./koala-model-group";
import { KoalaSheetClose } from "./koala-sheet";

// off-scale: the approved chat model menu specifies 11.5 px connection labels.
const connectionLabelClass = "px-2.5 pb-1 pt-3 text-[11.5px] font-medium text-foreground/50";

const effortOrder: ThinkingLevel[] = ["minimal", "low", "medium", "high", "xhigh", "max"];
/** Keep effort when supported; ties choose the higher of the two nearest levels. */
export function nearestChatEffort(
  level: ThinkingLevel | null | undefined,
  levels: ThinkingLevel[],
): ThinkingLevel | null {
  if (!levels.length) return null;
  const index = effortOrder.indexOf(level ?? "medium");
  return (
    [...levels].sort(
      (a, b) =>
        Math.abs(effortOrder.indexOf(a) - index) - Math.abs(effortOrder.indexOf(b) - index) ||
        effortOrder.indexOf(b) - effortOrder.indexOf(a),
    )[0] ?? null
  );
}
const sameModel = (a: ModelRoleChoice | null, b: ModelRoleChoice) =>
  a?.provider === b.provider && a.modelId === b.modelId && a.credentialId === b.credentialId;

/**
 * Koala: the model choice follows the agent across its chats, or one whole group. The page's
 * target also names the open chat, which the request refuses, so only the agent or group is kept.
 */
export function chatModelTarget(
  target: ChatModelTarget & { threadId?: string | null },
): ChatModelTarget {
  return "botId" in target ? { botId: target.botId } : { groupId: target.groupId };
}
export function ComposerModelPicker({
  target: pageTarget,
  activeName,
  onOpenSettings,
}: {
  target: ChatModelTarget & { threadId?: string | null };
  activeName?: string;
  onOpenSettings: () => void;
}) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const queries = useSpaceQueries();
  const userId = useQueryUserId();
  const client = useQueryClient();
  const target = chatModelTarget(pageTarget);
  const input = { target, expectedUserId: userId ?? undefined };
  const options = queries.chatModels.get.queryOptions({ input });
  const query = useQuery(options);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // A save is serialized, so an older response cannot replace the last choice.
  const choose = async (choice: ModelRoleChoice | null) => {
    if (pending) return;
    setPending(true);
    setError(null);
    try {
      await rpc.chatModels.set({ ...input, choice });
      await query.refetch();
    } catch {
      setError(t`Could not save the model. Try again.`);
    } finally {
      setPending(false);
    }
  };
  return (
    <ComposerModelPickerView
      value={query.data ?? null}
      activeName={activeName}
      group={"groupId" in target}
      pending={pending}
      error={error ?? (query.isError ? t`Could not load models. Try again.` : null)}
      onOpenSettings={onOpenSettings}
      onChoose={(choice) => void choose(choice)}
      onOpen={() => {
        void query.refetch();
      }}
      onAcknowledge={(noticeId) => {
        client.setQueryData(options.queryKey, (current: ChatModelView | undefined) =>
          current?.noticeId === noticeId
            ? { ...current, unavailableModel: null, noticeId: null }
            : current,
        );
        void rpc.chatModels.acknowledge({ ...input, noticeId }).catch(() => {});
      }}
    />
  );
}

/** Shared presentation for the real composer and offline visual fixtures. */
export function ComposerModelPickerView({
  value,
  activeName,
  group,
  onChoose,
  onAcknowledge,
  onOpenSettings,
  onOpen,
  pending = false,
  error,
}: {
  value: ChatModelView | null;
  activeName?: string;
  group: boolean;
  onChoose: (choice: ModelRoleChoice | null) => void;
  onAcknowledge: (noticeId: string) => void;
  onOpenSettings: () => void;
  onOpen?: () => void;
  pending?: boolean;
  error?: string | null;
}) {
  const { t } = useLingui();
  const narrow = useMedia("(max-width: 639px)");
  const space = useKoalaComposerSpace();
  // The key that opens the choice («…» at the top of the chat): a pop-up hangs from it.
  const anchor = useKoalaModelAnchor();
  const [open, setOpen] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  const noticeSeen = useRef<string | null>(null);
  const dragStart = useRef<number | null>(null);
  const selected = value?.effective;
  const empty = Boolean(value && !value.unavailableChoice && !value.connections.length);
  const showConnect = empty && !(value?.defaultFromAgent && selected);
  const showEffort = Boolean(selected?.thinkingLevels.length && selected.thinkingLevel);
  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (next) onOpen?.();
    else if (noticeSeen.current) {
      onAcknowledge(noticeSeen.current);
      noticeSeen.current = null;
    }
  };
  useEffect(() => {
    if (!open) return;
    if (value?.noticeId) noticeSeen.current = value.noticeId;
  }, [open, value]);
  useEffect(() => {
    if (!open) return;
    const focus = (event: FocusEvent) => {
      if (event.target instanceof HTMLTextAreaElement) changeOpen(false);
    };
    document.addEventListener("focusin", focus);
    return () => document.removeEventListener("focusin", focus);
  });
  // Koala fork: the model in effect is a default Koala Gateway refuses; the door says so too.
  const defaultInEffect = !value?.choice || Boolean(value?.unavailableChoice);
  const model = selected?.name ?? "";
  const name = !selected
    ? t`Model`
    : value?.defaultUnavailable && defaultInEffect
      ? t`${model} (unavailable)`
      : model;
  // Since the second look the choice has no key of its own in the field: it says what it holds
  // to the «…» key at the top of the chat (koala-chat-model-door.ts), which opens it.
  const openChoice = useRef(() => {});
  openChoice.current = () => changeOpen(true);
  const [openFromDoor] = useState(() => () => openChoice.current());
  const effortLabel =
    showEffort && selected?.thinkingLevel ? thinkingLevelLabel(selected.thinkingLevel) : null;
  // The door is there from the first drawing, also while the models load and when loading them
  // failed: the choice then says so, and opening it asks again.
  const doorModel = showConnect || !selected ? "" : name;
  useEffect(() => {
    setKoalaModelDoor({
      model: doorModel,
      effort: showConnect ? null : effortLabel,
      connect: showConnect,
      open: openFromDoor,
    });
  }, [doorModel, effortLabel, showConnect, openFromDoor]);
  // Under an open page the chat's head is covered and the field is docked below the page: there
  // the field carries a key of its own for the choice.
  const probe = useRef<HTMLSpanElement>(null);
  const dockedKey = useRef<HTMLButtonElement>(null);
  const [docked, setDocked] = useState(false);
  useLayoutEffect(() => {
    setDocked(Boolean(probe.current?.closest('[data-koala-composer-bar="docked"]')));
  });
  const dockedChoice = (
    <>
      <span ref={probe} hidden />
      {docked ? (
        <button
          type="button"
          ref={dockedKey}
          data-koala-model-key=""
          data-koala-touch
          aria-label={[t`Model and effort`, doorModel, showConnect ? null : effortLabel]
            .filter(Boolean)
            .join(": ")}
          onClick={() => changeOpen(true)}
        >
          <SlidersHorizontal aria-hidden="true" />
        </button>
      ) : null}
    </>
  );
  const hangsFrom = docked ? dockedKey.current : anchor;
  useEffect(() => () => setKoalaModelDoor(null), []);
  // Without a subscription the field keeps only its own keys: the invitation is a line above
  // it, there only while the subscription is missing, and its button goes straight to settings.
  // The line does what the menu did there: it asks for fresh data when it appears, and it shows
  // once that a chosen model is gone, until the person closes that or goes to connect.
  const notice = showConnect ? (space?.noticeSlot ?? null) : null;
  const goneModel = notice ? (value?.unavailableModel ?? null) : null;
  const goneNotice = notice ? (value?.noticeId ?? null) : null;
  const opened = useRef(onOpen);
  opened.current = onOpen;
  useEffect(() => {
    if (notice) opened.current?.();
  }, [notice]);
  const noticeLine = notice
    ? createPortal(
        <div data-koala-composer-notice data-koala-notice-lines={goneModel ? "2" : undefined}>
          <span className="min-w-0">
            {goneModel ? <KoalaGoneModelLine unavailableModel={goneModel} /> : null}
            <span className="block truncate">{t`No subscription connected`}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1">
            {goneModel && goneNotice ? (
              <Button
                variant="ghost"
                size="icon"
                data-koala-touch
                aria-label={t`Dismiss`}
                onClick={() => onAcknowledge(goneNotice)}
              >
                <X aria-hidden="true" />
              </Button>
            ) : null}
            <Button
              data-koala-touch
              data-koala-notice-action
              aria-label={t`Connect a subscription`}
              onClick={() => {
                if (goneNotice) onAcknowledge(goneNotice);
                onOpenSettings();
              }}
            >
              {t`Connect`}
            </Button>
          </span>
        </div>,
        notice,
      )
    : null;
  const choose = (model: ChatModelOption) =>
    onChoose({
      provider: model.provider,
      modelId: model.modelId,
      credentialId: model.credentialId,
      thinkingLevel: nearestChatEffort(selected?.thinkingLevel, model.thinkingLevels),
    });
  const effort = selected && (
    <div className="border-t border-border px-4 py-3">
      <p className="mb-2 text-label text-muted-foreground">{t`Reasoning effort`}</p>
      {selected.thinkingLevels.length ? (
        <fieldset
          aria-label={t`Reasoning effort`}
          className="flex min-w-0 rounded-[10px] bg-muted p-0.5 dark:bg-accent"
        >
          {selected.thinkingLevels.map((level) => (
            <button
              type="button"
              key={level}
              disabled={pending}
              aria-pressed={selected.thinkingLevel === level}
              onClick={() =>
                onChoose({
                  provider: selected.provider,
                  modelId: selected.modelId,
                  credentialId: selected.credentialId,
                  thinkingLevel: level,
                })
              }
              className={`h-9 min-w-0 flex-1 rounded-lg px-1 text-body-sm disabled:opacity-50 sm:h-[30px] ${selected.thinkingLevel === level ? "bg-background font-medium text-foreground shadow-sm dark:bg-foreground/20" : "text-muted-foreground"}`}
            >
              {thinkingLevelLabel(level)}
            </button>
          ))}
        </fieldset>
      ) : (
        <p className="text-label text-muted-foreground">{t`This model has no effort levels.`}</p>
      )}
    </div>
  );
  const defaultName = value?.defaultModel?.name ?? t`No model selected`;
  const defaultEffort = value?.defaultModel?.thinkingLevel
    ? thinkingLevelLabel(value.defaultModel.thinkingLevel).toLocaleLowerCase()
    : "";
  const agentName = activeName ?? "";
  const unavailableModel = value?.unavailableModel;
  const unavailableChoice = value?.unavailableChoice?.name;
  const choiceNotice = (unavailableModel: string) =>
    t`${unavailableModel} is unavailable. Choose a model to continue.`;
  const unavailableChoiceMessage = unavailableChoice ? choiceNotice(unavailableChoice) : null;
  // Koala fork: the default Koala Gateway refuses reads as unavailable, with the admitted models below.
  const defaultUnavailableMessage = value?.defaultUnavailable ? choiceNotice(defaultName) : null;
  const contents = (
    <>
      {error ? (
        <p role="alert" className="px-4 pt-3 text-label text-destructive">
          {error}
        </p>
      ) : null}
      {unavailableModel && empty ? (
        <p className="px-4 pt-3 text-label text-muted-foreground">{t`${unavailableModel} is unavailable. Choose a model to continue.`}</p>
      ) : null}
      {empty ? (
        <div data-koala-model-empty="" className="p-4">
          <h2 className="mb-2 text-body font-semibold">{t`No subscription connected`}</h2>
          <p className="mb-4 text-body-sm leading-5 text-muted-foreground">{t`Connect your subscription in settings to choose a model for this chat.`}</p>
          <Button
            data-koala-model-empty-go=""
            onClick={() => {
              changeOpen(false);
              onOpenSettings();
            }}
          >{t`Go to settings`}</Button>
        </div>
      ) : value ? (
        <>
          <div className="px-4 pb-2 pt-3 text-label text-muted-foreground">
            <p>{group ? t`For you, in this group` : t`For you, in this chat with ${agentName}`}</p>
            {value.unavailableChoice &&
            value.connections.some((connection) =>
              connection.models.some((model) => sameModel(value.choice, model)),
            ) ? (
              <p className="mt-2">{unavailableChoiceMessage}</p>
            ) : null}
            {unavailableModel ? (
              <p className="mt-2">{t`${unavailableModel} is unavailable. Choose a model to continue.`}</p>
            ) : null}
            {defaultUnavailableMessage && defaultInEffect ? (
              <p className="mt-2" data-koala-default-unavailable="">
                {defaultUnavailableMessage}
              </p>
            ) : null}
          </div>
          <div
            ref={(node) => {
              list.current = node;
              // The popup portal mounts after the open effect; scroll only once its list exists.
              if (open)
                node
                  ?.querySelector<HTMLElement>('[aria-selected="true"]')
                  ?.scrollIntoView?.({ block: "nearest" });
            }}
            role="listbox"
            aria-label={t`Model`}
            className={`overflow-y-auto overscroll-contain px-1.5 pb-1.5 ${value.connections.reduce((count, connection) => count + connection.models.length, 0) > 6 ? "max-h-[300px]" : "max-h-[min(480px,calc(100dvh-200px))]"}`}
            onKeyDown={(event) => {
              if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
              const rows = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'),
              );
              const index = rows.indexOf(document.activeElement as HTMLButtonElement);
              const next =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? rows.length - 1
                    : (index + (event.key === "ArrowDown" ? 1 : -1) + rows.length) % rows.length;
              event.preventDefault();
              rows[next]?.focus();
            }}
          >
            <button
              type="button"
              role="option"
              aria-selected={!value.choice}
              disabled={pending}
              onClick={() => onChoose(null)}
              className={`flex min-h-11 w-full items-center gap-2 rounded-[9px] px-2.5 py-2 text-left hover:bg-accent ${!value.choice ? "bg-accent font-medium" : ""}`}
            >
              <span className="min-w-0 flex-1">
                <span className="block text-body">{t`Default`}</span>
                <span className="block text-label font-normal text-muted-foreground">
                  {group
                    ? t`Each agent uses its own model, or the one from your settings`
                    : defaultUnavailableMessage
                      ? defaultUnavailableMessage
                      : value.defaultFromAgent
                        ? defaultEffort
                          ? t`Agent default: ${defaultName} with ${defaultEffort} effort`
                          : t`Agent default: ${defaultName}`
                        : defaultEffort
                          ? t`${defaultName} with ${defaultEffort} effort, from settings`
                          : t`${defaultName}, from settings`}
                </span>
              </span>
              {!value.choice ? <Check size={16} /> : null}
            </button>
            {value.unavailableChoice &&
            !value.connections.some((connection) =>
              connection.models.some((model) => sameModel(value.choice, model)),
            ) ? (
              <button
                type="button"
                role="option"
                aria-selected="true"
                disabled
                className="flex w-full items-center gap-2 rounded-[9px] bg-accent px-2.5 py-2 text-left"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-body">{value.unavailableChoice.name}</span>
                  <span className="block text-label text-muted-foreground">
                    {unavailableChoiceMessage}
                  </span>
                </span>
                <Check size={16} />
              </button>
            ) : null}
            {value.connections.map((connection) => {
              const heading = koalaModelGroup(connection, value.connections);
              return (
                // biome-ignore lint/a11y/useSemanticElements: ARIA listbox options belong to a labelled group, not a form fieldset.
                <div key={connection.id} role="group" aria-label={heading.accessibleName}>
                  <p className={connectionLabelClass}>
                    {heading.name}
                    {heading.label ? (
                      <span className="text-muted-foreground"> ({heading.label})</span>
                    ) : null}
                  </p>
                  {connection.models.map((model) => {
                    const chosen = sameModel(value.choice, model);
                    return (
                      <button
                        type="button"
                        role="option"
                        data-model={model.modelId}
                        aria-selected={chosen}
                        key={`${model.provider}:${model.modelId}`}
                        disabled={pending}
                        onClick={() => choose(model)}
                        className={`flex h-11 w-full items-center gap-2 rounded-[9px] px-2.5 text-left text-body hover:bg-accent disabled:opacity-50 sm:h-9 ${chosen ? "bg-accent font-medium" : ""}`}
                      >
                        <span className="min-w-0 flex-1 truncate">{model.name}</span>
                        {!model.thinkingLevels.length ? (
                          <span className="text-label font-normal text-foreground/50">{t`no effort`}</span>
                        ) : null}
                        {chosen ? <Check size={16} className="shrink-0" /> : null}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
          {effort}
        </>
      ) : (
        <p className="p-4 text-body-sm text-muted-foreground">{t`Loading models…`}</p>
      )}
    </>
  );
  if (narrow)
    return (
      <>
        {noticeLine}
        {dockedChoice}
        <Sheet open={open} onOpenChange={changeOpen}>
          <SheetContent
            side="bottom"
            data-koala-model-choice
            finalFocus={() => hangsFrom ?? true}
            initialFocus={() =>
              list.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? true
            }
            showCloseButton={false}
            className="gap-0 rounded-t-[20px] border-border pb-[env(safe-area-inset-bottom)] text-foreground"
          >
            <SheetTitle className="sr-only">{t`Model and effort`}</SheetTitle>
            {/* With nothing to choose, the sheets' round X instead of the handle (ritocco 16). */}
            {empty ? <KoalaSheetClose /> : null}
            <div
              hidden={empty}
              className="flex h-7 touch-none items-center justify-center"
              onPointerDown={(event) => {
                dragStart.current = event.clientY;
                event.currentTarget.setPointerCapture(event.pointerId);
              }}
              onPointerUp={(event) => {
                if (dragStart.current !== null && event.clientY - dragStart.current > 50)
                  changeOpen(false);
                dragStart.current = null;
              }}
            >
              <span className="h-1 w-9 rounded-full bg-foreground/20" />
            </div>
            {contents}
          </SheetContent>
        </Sheet>
      </>
    );
  return (
    <>
      {noticeLine}
      {dockedChoice}
      <Popover open={open} onOpenChange={changeOpen}>
        <PopoverContent
          anchor={hangsFrom}
          side={docked ? "top" : "bottom"}
          data-koala-model-choice
          finalFocus={() => hangsFrom ?? true}
          initialFocus={() =>
            list.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? true
          }
          align="end"
          sideOffset={8}
          className={`gap-0 overflow-hidden rounded-2xl border border-border bg-popover p-0 text-foreground ring-0 shadow-[0_8px_28px_rgb(0_0_0/0.1)] dark:shadow-[0_8px_28px_rgb(0_0_0/0.5)] ${empty ? "w-[300px]" : "w-[320px]"}`}
        >
          {contents}
        </PopoverContent>
      </Popover>
    </>
  );
}

/** The same sentence the menu shows once when a chosen model is gone, on the line above the field. */
function KoalaGoneModelLine({ unavailableModel }: { unavailableModel: string }) {
  const { t } = useLingui();
  return (
    <span className="block" role="status">
      {t`${unavailableModel} is unavailable. Choose a model to continue.`}
    </span>
  );
}
