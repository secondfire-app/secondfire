import { SwitchField } from "@rakazo/ui-web";
import { observeVoiceSettingsRead, selectVoiceProvider } from "@rakazo/contracts";
import { Trans, useLingui } from "@lingui/react/macro";
import type {
  SettingsScope,
  VoiceCatalogEntry,
  VoiceCredential,
  VoiceDraftField,
  VoiceInfo,
  VoiceStatus,
} from "@rakazo/contracts";
import {
  companyVoiceCatalog,
  companyVoiceCredentials,
  OPENAI_COMPATIBLE_PROVIDER_ID,
} from "@rakazo/contracts";
import { fetchFresh } from "@rakazo/core/query";
import { bestEffort } from "@rakazo/logging/best-effort";
import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
  Field,
  FieldLabel,
  Input,
  OptionSelect,
  Spinner,
  toast,
} from "@rakazo/ui-web";
import { isCancelledError, useQueryClient } from "@tanstack/react-query";
import { Play, XIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Notice } from "../../components/Notice";
import {
  SettingsGroup,
  SettingsRow,
  SettingsSwitchRow,
} from "../../components/settings/SettingsRows";
import { callAutoLanguage } from "../../lib/calls/call-language-preference";
import { useCallSession } from "../../lib/calls/call-session";
import { speaker } from "../../lib/calls/tts";
import { useSpaceQueries } from "../../lib/query/query";
import { preferencesChanges } from "../../lib/query/space-changes";
import { useBoundSpaceId, useSpaceRpc } from "../../lib/query/space-rpc";
import { errorText } from "../../lib/query/user-error";
import { useEventListener } from "../../lib/use-event-listener";
import { VoiceModelConnectionActions } from "./voice-model-connection-actions";

export function VoiceSettingsOverlay({
  onClose,
  embedded = false,
  onBusyChange,
  scope,
}: {
  onClose: () => void;
  /** Render the content only, inside the shared Settings shell's scroller. */
  embedded?: boolean;
  onBusyChange?: (busy: boolean) => void;
  /**
   * The account's voice, or the bound Space's own when it overrides it. Connections are
   * account-wide, so a Space only picks among them and connects missing ones.
   */
  scope: SettingsScope;
}) {
  const rpc = useSpaceRpc();
  const spaceId = useBoundSpaceId() ?? null;
  const queries = useSpaceQueries();
  const queryClient = useQueryClient();
  const scoped = { input: { scope } };
  // A revisit opens with what this scope showed last time and refreshes it in the background.
  const [cached] = useState(() => {
    const savedCatalog = queryClient.getQueryData(queries.voice.catalog.queryKey());
    const catalog = savedCatalog && companyVoiceCatalog(savedCatalog);
    const savedCredentials = queryClient.getQueryData(queries.voice.credentials.queryKey(scoped));
    const status = queryClient.getQueryData(queries.voice.status.queryKey(scoped));
    if (!catalog || !savedCredentials || !status) return null;
    const credentials = companyVoiceCredentials(catalog, savedCredentials);
    const provider = status.provider ?? catalog[0]?.id ?? "";
    const credential = credentials.find((entry) => entry.provider === provider);
    const voices = credential
      ? (queryClient.getQueryData(queries.voice.voices.queryKey({ input: { provider, scope } })) ??
        [])
      : [];
    return { catalog, credentials, status, provider, credential, voices };
  });
  const { t } = useLingui();
  const call = useCallSession();
  const autoLanguage = callAutoLanguage.use();
  const voiceSelectId = useId();
  const providerSelectId = useId();
  const [catalog, setCatalog] = useState<VoiceCatalogEntry[]>(cached?.catalog ?? []);
  const [credentials, setCredentials] = useState<VoiceCredential[]>(cached?.credentials ?? []);
  const [status, setStatus] = useState<VoiceStatus | null>(cached?.status ?? null);
  const [provider, setProvider] = useState(cached?.provider ?? "");
  // The provider being edited, read by loads that finish after the user picked another one.
  const providerRef = useRef(provider);
  // Fields the user changed since the form was last filled; a background refresh keeps them.
  const edited = useRef(new Set<"voiceId">());
  // Each list remembers its provider, so one provider's voices never show under another.
  const [voiceList, setVoiceList] = useState<{ provider: string; voices: VoiceInfo[] }>({
    provider: cached?.provider ?? "",
    voices: cached?.voices ?? [],
  });
  const voices = voiceList.provider === provider ? voiceList.voices : NO_VOICES;
  const [voiceId, setVoiceId] = useState(
    cached?.credential?.voiceId || (cached?.credential ? (cached.voices[0]?.id ?? "") : ""),
  );
  const voicesRequest = useRef(0);
  const readsVersion = useRef(0);
  const [loading, setLoading] = useState(!cached);
  const [pending, setPending] = useState<"connect" | "disconnect" | "voice" | "test" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const busy = pending !== null;

  useEffect(() => {
    return () => onBusyChange?.(false);
  }, [onBusyChange]);

  function markPending(next: "connect" | "disconnect" | "voice" | "test" | null) {
    setPending(next);
    onBusyChange?.(next !== null);
  }

  /**
   * Fill the form from the provider's saved credential; voices load without blocking the form.
   * A background refresh of the provider already on screen keeps only the fields the user has
   * edited; the rest follow the saved settings, which may have changed elsewhere.
   */
  function showProvider(
    nextProvider: string,
    nextCredentials: VoiceCredential[],
    keepForm = false,
  ) {
    const request = ++voicesRequest.current;
    const cred = nextCredentials.find((entry) => entry.provider === nextProvider);
    const activeVoice = cred?.voiceId ?? "";
    const keep = (field: "voiceId") => keepForm && edited.current.has(field);
    if (!keepForm) {
      edited.current.clear();
      providerRef.current = nextProvider;
      setProvider(nextProvider);
      setVoiceList({ provider: nextProvider, voices: [] });
    }
    if (!keep("voiceId")) setVoiceId(activeVoice);
    if (!cred) return Promise.resolve();
    return queryClient
      .fetchQuery(
        queries.voice.voices.queryOptions({
          input: { provider: nextProvider, scope },
          staleTime: 0,
        }),
      )
      .then(
        (listed) => {
          if (request !== voicesRequest.current) return;
          setVoiceList({ provider: nextProvider, voices: listed });
          if (!keep("voiceId") && !activeVoice && listed[0]) setVoiceId(listed[0].id);
        },
        (err: unknown) => {
          if (request !== voicesRequest.current) return;
          if (!isCancelledError(err)) setVoiceList({ provider: nextProvider, voices: [] });
          throw err;
        },
      );
  }

  /** After a change (every call but the one on open) it never reuses a read sent before it. */
  async function refresh(nextProvider?: string, { keepForm = false, reuse = false } = {}) {
    const [rawCatalog, rawCredentials, nextStatus] = await Promise.all([
      fetchFresh(queryClient, queries.voice.catalog.queryOptions(), { reuse }),
      fetchFresh(queryClient, queries.voice.credentials.queryOptions(scoped), { reuse }),
      fetchFresh(queryClient, queries.voice.status.queryOptions(scoped), { reuse }),
    ]);
    const nextCatalog = companyVoiceCatalog(rawCatalog);
    const nextCredentials = companyVoiceCredentials(nextCatalog, rawCredentials);
    const current = providerRef.current;
    const selected = selectVoiceProvider(nextCatalog, nextProvider, current, nextStatus.provider);
    setCatalog(nextCatalog);
    setCredentials(nextCredentials);
    setStatus(nextStatus);
    await showProvider(selected, nextCredentials, keepForm && selected === current);
  }

  async function chooseProvider(nextProvider: string) {
    setError(null);
    const cred = credentials.find((entry) => entry.provider === nextProvider);
    if (
      catalog.find((entry) => entry.id === nextProvider)?.keyless &&
      cred?.voiceId &&
      status?.provider !== nextProvider
    ) {
      markPending("voice");
      try {
        const saved = await rpc.voice.setVoice({
          scope,
          voiceId: cred.voiceId,
          provider: nextProvider,
        });
        setStatus(saved);
        queryClient.setQueryData(queries.voice.status.queryKey(scoped), saved);
      } catch (err) {
        setError(errorText(err, t`Could not save that voice`));
        return;
      } finally {
        markPending(null);
      }
    }
    await showProvider(nextProvider, credentials).catch((err: unknown) =>
      setError(errorText(err, t`Could not load voice settings`)),
    );
  }

  function reloadVoice(keepForm: boolean, reuse: boolean) {
    const read = refresh(undefined, { keepForm, reuse });
    const version = readsVersion.current;
    observeVoiceSettingsRead(read, {
      isCurrent: () => version === readsVersion.current,
      isCancelled: isCancelledError,
      bestEffort,
      onError: (err) => setError(errorText(err, t`Could not load voice settings`)),
      onSettled: () => setLoading(false),
    });
  }

  useEffect(() => {
    reloadVoice(Boolean(cached), true);
  }, []);
  useEventListener(preferencesChanges, "change", () => {
    reloadVoice(true, false);
  });

  const selected = catalog.find((entry) => entry.id === provider) ?? catalog[0];
  const credential = credentials.find((entry) => entry.provider === provider);
  const hiddenSelfHosted =
    !catalog.some((entry) => entry.id === OPENAI_COMPATIBLE_PROVIDER_ID) &&
    credentials.some((entry) => entry.provider === OPENAI_COMPATIBLE_PROVIDER_ID);
  const voiceOptions = useMemo(
    () => (voices.length ? voices : voiceId ? [{ id: voiceId, label: voiceId }] : []),
    [voices, voiceId],
  );

  // A provider that lists its models lists each model's voices, so typing is the way out only
  // when a model names none.
  const typedVoice =
    Boolean(selected?.freeformVoice) && (!selected?.speechModels || voices.length === 0);
  const managesConnection = scope === "account" || !credential;
  const keyless = selected?.id === "macos";
  const modelConnections =
    selected?.modelConnections?.filter((c) => c.id !== credential?.modelCredentialId) ?? [];

  async function connect(modelCredentialId?: string): Promise<boolean> {
    if (!selected || (!modelCredentialId && !keyless)) return false;
    setError(null);
    setNotice(null);
    markPending("connect");
    try {
      let connected: VoiceCredential;
      try {
        connected = await rpc.voice.connect({
          scope,
          provider: selected.id,
          apiKey: "",
          modelCredentialId,
          voiceId: voiceId || undefined,
        });
      } catch (err) {
        setError(errorText(err, t`Could not connect this voice provider`));
        return false;
      }
      edited.current.delete("voiceId");
      setNotice(t`Connected ${selected.name}.`);
      // The saved connection (the server may have picked another voice for a new address) shows
      // at once in untouched fields, so a failed read after it cannot leave stale values to send.
      const nextCredentials = credentials.some((entry) => entry.provider === connected.provider)
        ? credentials.map((entry) => (entry.provider === connected.provider ? connected : entry))
        : [...credentials, connected];
      setCredentials(nextCredentials);
      queryClient.setQueryData(queries.voice.credentials.queryKey(scoped), nextCredentials);
      void showProvider(selected.id, nextCredentials, true).catch(() => undefined);
      // The connect is saved; a failed read after it only leaves the form behind.
      await refresh(selected.id, { keepForm: true }).catch((err: unknown) =>
        setError(errorText(err, t`Could not load voice settings`)),
      );
      return true;
    } finally {
      markPending(null);
    }
  }

  async function disconnectProvider(providerId = credential?.provider) {
    if (!providerId) return;
    setError(null);
    markPending("disconnect");
    try {
      try {
        await rpc.voice.disconnect({ provider: providerId });
      } catch (err) {
        setError(errorText(err, t`Could not disconnect this voice provider`));
        return;
      }
      if (providerId === providerRef.current) setVoiceId("");
      const drop = (current: VoiceCredential[]) =>
        current.filter((entry) => entry.provider !== providerId);
      setCredentials(drop);
      queryClient.setQueryData(queries.voice.credentials.queryKey(scoped), (current) =>
        current ? drop(current) : current,
      );
      await refresh(providerId).catch((err: unknown) =>
        setError(errorText(err, t`Could not load voice settings`)),
      );
    } finally {
      markPending(null);
    }
  }

  async function chooseVoice(nextVoiceId: string) {
    edited.current.add("voiceId");
    setVoiceId(nextVoiceId);
    if (!credential) return;
    markPending("voice");
    setError(null);
    try {
      try {
        await rpc.voice.setVoice({ scope, voiceId: nextVoiceId, provider: selected?.id });
      } catch (err) {
        setError(errorText(err, t`Could not save that voice`));
        return;
      }
      // Saved, so a later model change may show the voice the server moves it to.
      edited.current.delete("voiceId");
      // The voice is saved; a failed read after it only leaves the form behind.
      await refresh(selected?.id, { keepForm: true }).catch((err: unknown) =>
        setError(errorText(err, t`Could not load voice settings`)),
      );
    } finally {
      markPending(null);
    }
  }

  async function testVoice() {
    // The sample uses the call's speaker, so it would cut off the reply.
    if (call) return;
    setError(null);
    markPending("test");
    try {
      await speaker.speak(t`Hi, this is how I'll sound when I read replies out loud.`, {
        spaceId,
        scope,
      });
      if (speaker.state.error) {
        setError(speaker.state.error);
        return;
      }
      const served = speaker.substitutedVoice;
      toast.success(
        served
          ? t`That voice isn't offered by this server, so it used ${served} instead.`
          : t`If you heard that, voice is ready.`,
      );
    } catch (err) {
      setError(errorText(err, t`Could not play a test clip`));
    } finally {
      markPending(null);
    }
  }

  const content = (
    <div className="space-y-4">
      {loading && !catalog.length ? (
        <div className="grid place-items-center py-10">
          <Spinner
            className="size-5 text-muted-foreground"
            aria-label={t`Loading voice providers…`}
          />
        </div>
      ) : null}
      {error ? <p className="mb-4 text-body text-destructive">{error}</p> : null}
      {notice ? <p className="mb-4 text-body text-success">{notice}</p> : null}
      <p className="mb-4 text-body-sm">
        Il servizio vocale lo configura l’azienda. Puoi usare la voce locale o un modello vocale
        aziendale concesso.
      </p>
      {catalog.length ? (
        <Field>
          <FieldLabel htmlFor={providerSelectId}>
            <Trans>Provider</Trans>
          </FieldLabel>
          <OptionSelect
            id={providerSelectId}
            value={provider}
            disabled={busy}
            options={catalog.map((entry) => ({
              value: entry.id,
              label: credentials.some((cred) => cred.provider === entry.id)
                ? `${entry.name} (${t`Connected`})`
                : entry.name,
            }))}
            onValueChange={(next) => void chooseProvider(next)}
          />
        </Field>
      ) : null}
      {hiddenSelfHosted && scope === "account" ? (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => void disconnectProvider(OPENAI_COMPATIBLE_PROVIDER_ID)}
        >
          <Trans>Disconnect Self-hosted</Trans>
        </Button>
      ) : null}
      {selected ? (
        <>
          {managesConnection ? (
            <>
              <VoiceModelConnectionActions
                choices={modelConnections}
                linked={Boolean(credential?.modelCredentialId)}
                disabled={busy}
                onChoose={connect}
              />
              {keyless && !credential ? (
                <Button
                  type="button"
                  className="mt-3"
                  disabled={busy}
                  onClick={() => void connect()}
                >
                  Attiva la voce locale
                </Button>
              ) : null}
              {credential ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-3"
                  // A sign-in finishing after a disconnect would connect voice again.
                  disabled={busy}
                  onClick={() => void disconnectProvider()}
                >
                  {pending === "disconnect" ? (
                    <Trans>Disconnecting…</Trans>
                  ) : keyless ? (
                    <Trans>Turn off</Trans>
                  ) : (
                    <Trans>Disconnect</Trans>
                  )}
                </Button>
              ) : null}
            </>
          ) : null}

          {credential ? (
            <>
              <Field className="mt-6">
                <FieldLabel htmlFor={voiceSelectId}>
                  <Trans>Voice</Trans>
                </FieldLabel>
                {typedVoice ? (
                  <>
                    <Input
                      id={voiceSelectId}
                      list={`${voiceSelectId}-list`}
                      className="w-full"
                      value={voiceId}
                      disabled={busy}
                      onChange={(event) => {
                        edited.current.add("voiceId");
                        setVoiceId(event.target.value);
                      }}
                      onBlur={() => {
                        const next = voiceId.trim();
                        if (next && next !== credential?.voiceId) void chooseVoice(next);
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== "Enter") return;
                        event.preventDefault();
                        event.currentTarget.blur();
                      }}
                    />
                    <datalist id={`${voiceSelectId}-list`}>
                      {voiceOptions.map((voice) => (
                        <option key={voice.id} value={voice.id}>
                          {voice.label}
                          {voice.description ? ` (${voice.description})` : ""}
                        </option>
                      ))}
                    </datalist>
                  </>
                ) : (
                  <OptionSelect
                    id={voiceSelectId}
                    value={voiceId}
                    disabled={busy}
                    options={voiceOptions.map((voice) => ({
                      value: voice.id,
                      label: voice.description
                        ? `${voice.label} (${voice.description})`
                        : voice.label,
                    }))}
                    onValueChange={(next) => void chooseVoice(next)}
                  />
                )}
              </Field>
            </>
          ) : null}
        </>
      ) : null}
      {status?.ready ? (
        <Button
          type="button"
          variant="secondary"
          className="mt-4"
          disabled={busy || !status?.ready || call !== null}
          onClick={() => void testVoice()}
        >
          {pending === "test" ? <Trans>Playing…</Trans> : <Trans>Hear a sample</Trans>}
        </Button>
      ) : null}
      {scope === "account" ? (
        <SwitchField
          className="mt-6"
          label={t`Detect call language automatically`}
          checked={autoLanguage}
          onCheckedChange={(checked) => callAutoLanguage.set(checked)}
        />
      ) : null}
    </div>
  );

  if (embedded) {
    return <div data-testid="voice-settings">{content}</div>;
  }

  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (open) return;
        if (busy) {
          details.cancel();
          return;
        }
        onClose();
      }}
    >
      <DialogContent
        data-testid="voice-settings"
        aria-describedby={undefined}
        showCloseButton={false}
        className="flex h-[min(680px,calc(100%-2rem))] w-[920px] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:h-[min(680px,calc(100%-5rem))] sm:max-w-[calc(100%-5rem)]"
      >
        <div className="flex items-start justify-between px-6 pt-6 sm:px-8 sm:pt-7">
          <DialogTitle className="text-heading2 font-medium text-foreground">
            <Trans>Voice</Trans>
          </DialogTitle>
          <DialogClose
            aria-label={t`Close voice settings`}
            disabled={busy}
            render={<Button variant="ghost" size="icon-sm" />}
          >
            <XIcon />
          </DialogClose>
        </div>
        <div className="rk-scroll min-h-0 flex-1 overflow-y-auto px-6 py-6 sm:px-8">
          <div className="max-w-xl">{content}</div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

const NO_VOICES: VoiceInfo[] = [];
