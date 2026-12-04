import type { VoiceDraftField } from "@rakazo/contracts";
import { useLingui } from "@lingui/react/macro";
import type { VoiceCatalogEntry, VoiceCredential, VoiceInfo, VoiceStatus } from "@rakazo/contracts";
import {
  companyVoiceCatalog,
  companyVoiceCredentials,
  OPENAI_COMPATIBLE_PROVIDER_ID,
} from "@rakazo/contracts";
import { fetchFresh, writeSaved } from "@rakazo/core/query";
import { isCancelledError } from "@tanstack/react-query";
import { useFocusEffect, useLocalSearchParams } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { VoiceModelConnectionActions } from "../../components/models/voice-model-connection-actions";
import { NativeActionButton } from "../../components/native/native-action-button";
import { NativeSwitch } from "../../components/native/native-switch";
import { LoadFailure } from "../../components/ui/load-failure";
import { MenuPicker } from "../../components/ui/menu-picker";
import { errorText } from "../../lib/api/user-error";
import {
  loadCallAutoLanguage,
  saveCallAutoLanguage,
} from "../../lib/calls/call-language-preference";
import {
  loadCallGreetingEnabled,
  loadCallSoundsEnabled,
  loadWaitSoundEnabled,
  playCallCue,
  saveCallGreetingEnabled,
  saveCallSoundsEnabled,
  saveWaitSoundEnabled,
} from "../../lib/calls/call-sounds";
import { useSideInsets } from "../../lib/layout/side-insets";
import { native, useThemedStyles } from "../../lib/native/native";
import { queryClient, rpcQuery } from "../../lib/query/query";
import type { SettingsTarget } from "../../lib/query/settings-target";
import { settingsRpc, settingsTarget } from "../../lib/query/settings-target";
import { loadDeviceVoiceEnabled, saveDeviceVoiceEnabled } from "../../lib/voice/device-voice";
import { speakText } from "../../lib/voice/voice";
import { createVoiceStyles } from "../../lib/voice/voice-settings-styles";

const DEVICE_CHOICE = "device";

type VoiceField = "voiceId";

/** A Space's override is read from that Space even when another one is selected. */
const targetSpace = (target: SettingsTarget) =>
  target.scope === "space" ? target.spaceId : undefined;
const voiceReads = (target: SettingsTarget) => {
  const input = { scope: target.scope };
  const spaceId = targetSpace(target);
  return {
    catalog: rpcQuery("voice/catalog", undefined, spaceId),
    credentials: rpcQuery("voice/credentials", input, spaceId),
    status: rpcQuery("voice/status", input, spaceId),
  };
};
const voicesRead = (target: SettingsTarget, provider: string) =>
  rpcQuery("voice/voices", { provider, scope: target.scope }, targetSpace(target));
function pickProvider(catalog: VoiceCatalogEntry[], status: VoiceStatus, preferred?: string) {
  return (
    [preferred, status.provider].find((id) => catalog.some((entry) => entry.id === id)) ??
    catalog[0]?.id ??
    ""
  );
}

/** What this screen showed last in this space, so a revisit paints it before refreshing. */
function cachedVoiceSettings(target: SettingsTarget) {
  const reads = voiceReads(target);
  const saved = queryClient.getQueryData(reads.catalog.queryKey);
  const catalog = saved && companyVoiceCatalog(saved);
  const savedCredentials = queryClient.getQueryData(reads.credentials.queryKey);
  const status = queryClient.getQueryData(reads.status.queryKey);
  if (!catalog || !savedCredentials || !status) return null;
  const credentials = companyVoiceCredentials(catalog, savedCredentials);
  const provider = pickProvider(catalog, status);
  const credential = credentials.find((entry) => entry.provider === provider);
  const voices = credential ? queryClient.getQueryData(voicesRead(target, provider).queryKey) : [];
  return { catalog, credentials, status, provider, credential, voices: voices ?? [] };
}

/**
 * The voice that reads replies out loud. Opened with a Space, it edits that Space's override;
 * this device's voice and sounds stay with the device, so only the account's screen shows them.
 */
export default function VoiceSettings() {
  const params = useLocalSearchParams<{ spaceId?: string }>();
  const target = useMemo(() => settingsTarget(params.spaceId), [params.spaceId]);
  const rpc = useMemo(() => settingsRpc(target), [target]);
  const scope = target.scope;
  const deviceSettings = scope === "account";
  const sideInsets = useSideInsets();
  const styles = useThemedStyles(createVoiceStyles);
  const { t } = useLingui();
  const [cached] = useState(() => cachedVoiceSettings(target));
  const [catalog, setCatalog] = useState<VoiceCatalogEntry[]>(cached?.catalog ?? []);
  const [credentials, setCredentials] = useState<VoiceCredential[]>(cached?.credentials ?? []);
  const [status, setStatus] = useState<VoiceStatus | null>(cached?.status ?? null);
  const [voices, setVoices] = useState<VoiceInfo[]>(cached?.voices ?? []);
  const [provider, setProvider] = useState(cached?.provider ?? "");
  const [voiceId, setVoiceId] = useState(cached?.credential?.voiceId ?? "");
  // Fields typed into since the last load; an opening refresh keeps them only while their
  // provider stays selected.
  const edited = useRef(new Set<VoiceDraftField>());
  // The provider chosen last, ahead of the render that shows it, so a field still showing the
  // previous provider cannot type into the next one.
  const selectedProvider = useRef(provider);
  // Every load and action bumps this, so an older refresh never lands over a newer choice.
  const loadRevision = useRef(0);
  const [deviceVoice, setDeviceVoice] = useState(false);
  const [deviceVoiceReady, setDeviceVoiceReady] = useState(!deviceSettings);
  const [callSounds, setCallSounds] = useState<boolean | null>(null);
  const [waitSound, setWaitSound] = useState<boolean | null>(null);
  const [callGreeting, setCallGreeting] = useState<boolean | null>(null);
  const [autoLanguage, setAutoLanguage] = useState<boolean | null>(null);
  // Prevent stale reads from overwriting a saved preference.
  const callPrefsRevision = useRef(0);
  const callPrefSaving = useRef(false);
  // Only the first visit waits; a revisit paints what it saw last and refreshes behind it.
  const [loading, setLoading] = useState(!cached);
  const [pending, setPending] = useState<
    "connect" | "disconnect" | "voice" | "speech" | "test" | "device-voice" | null
  >(null);
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const deviceVoiceRevision = useRef(0);
  const deviceVoiceSaveInFlight = useRef(false);

  /**
   * Opening keeps fields typed into meanwhile and may share a read already in flight; after a
   * change, fields take the server's value from a read sent afterwards, except those `keepForm`
   * keeps because they were typed into meanwhile.
   */
  const load = useCallback(
    async (nextProvider?: string, { keepForm = false, reuse = false } = {}) => {
      const revision = ++loadRevision.current;
      if (!keepForm) edited.current.clear();
      const reads = voiceReads(target);
      const fresh = { reuse };
      const [rawCatalog, rawCredentials, nextStatus] = await Promise.all([
        fetchFresh(queryClient, reads.catalog, fresh),
        fetchFresh(queryClient, reads.credentials, fresh),
        fetchFresh(queryClient, reads.status, fresh),
      ]);
      if (revision !== loadRevision.current) return;
      setLoadError(null);
      const nextCatalog = companyVoiceCatalog(rawCatalog);
      const nextCredentials = companyVoiceCredentials(nextCatalog, rawCredentials);
      const selected = pickProvider(nextCatalog, nextStatus, nextProvider);
      if (selected !== selectedProvider.current) edited.current.clear();
      setCatalog(nextCatalog);
      setCredentials(nextCredentials);
      setStatus(nextStatus);
      selectedProvider.current = selected;
      setProvider(selected);
      const cred = nextCredentials.find((entry) => entry.provider === selected);
      if (!edited.current.has("voiceId")) setVoiceId(cred?.voiceId ?? "");
      if (cred) {
        const nextVoices = await fetchFresh(queryClient, voicesRead(target, selected), fresh);
        if (revision === loadRevision.current) setVoices(nextVoices);
      } else {
        setVoices([]);
      }
    },
    [target],
  );

  const edit = (field: VoiceDraftField, set: (value: string) => void) => (value: string) => {
    if (provider !== selectedProvider.current) return;
    edited.current.add(field);
    set(value);
  };

  const open = useCallback(() => {
    void load(undefined, { keepForm: true, reuse: true })
      .catch((err: unknown) => {
        // A newer read replaced this one and reports for both.
        if (!isCancelledError(err)) setLoadError(errorText(err, t`Could not load voice settings`));
      })
      .finally(() => setLoading(false));
  }, [load, t]);

  useFocusEffect(
    useCallback(() => {
      open();
      if (!deviceSettings) return;
      const revision = ++deviceVoiceRevision.current;
      void loadDeviceVoiceEnabled()
        .then((value) => {
          if (deviceVoiceSaveInFlight.current) return;
          if (deviceVoiceRevision.current !== revision) return;
          setDeviceVoice(value);
          setDeviceVoiceReady(true);
        })
        .catch((err: unknown) => {
          if (deviceVoiceSaveInFlight.current) return;
          if (deviceVoiceRevision.current !== revision) return;
          setDeviceVoiceReady(true);
          setError(errorText(err, t`Could not load voice settings`));
        });
      const callRevision = callPrefsRevision.current;
      void Promise.allSettled([
        loadCallSoundsEnabled(),
        loadWaitSoundEnabled(),
        loadCallGreetingEnabled(),
        loadCallAutoLanguage(),
      ]).then(([calls, waiting, greeting, language]) => {
        if (callPrefSaving.current || callPrefsRevision.current !== callRevision) return;
        setCallSounds(calls.status === "fulfilled" ? calls.value : null);
        setWaitSound(waiting.status === "fulfilled" ? waiting.value : null);
        setCallGreeting(greeting.status === "fulfilled" ? greeting.value : null);
        setAutoLanguage(language.status === "fulfilled" ? language.value : null);
        const failed = [calls, waiting, greeting, language].find(
          (result) => result.status === "rejected",
        );
        if (failed?.status === "rejected") {
          setError(errorText(failed.reason, t`Could not load voice settings`));
        }
      });
    }, [deviceSettings, open, t]),
  );

  /** One call preference save at a time; a failed save rolls back only that switch. */
  async function saveCallPref(
    next: boolean,
    show: (value: boolean) => void,
    save: (value: boolean) => Promise<void>,
  ): Promise<boolean> {
    if (callPrefSaving.current) return false;
    callPrefSaving.current = true;
    callPrefsRevision.current += 1;
    show(next);
    try {
      await save(next);
      return true;
    } catch {
      show(!next);
      setError(t`Could not save that preference`);
      return false;
    } finally {
      callPrefSaving.current = false;
      callPrefsRevision.current += 1;
    }
  }

  async function toggleWaitSound(next: boolean) {
    if (waitSound === null) return;
    await saveCallPref(next, setWaitSound, saveWaitSoundEnabled);
  }

  async function toggleCallGreeting(next: boolean) {
    if (callGreeting === null) return;
    await saveCallPref(next, setCallGreeting, saveCallGreetingEnabled);
  }

  async function toggleCallSounds(next: boolean) {
    if (callSounds === null) return;
    const saved = await saveCallPref(next, setCallSounds, saveCallSoundsEnabled);
    // The preview is a courtesy: if it cannot play, the saved choice still stands.
    if (saved && next) await playCallCue("start").catch(() => undefined);
  }

  async function saveDeviceVoice(next: boolean): Promise<boolean> {
    deviceVoiceSaveInFlight.current = true;
    deviceVoiceRevision.current++;
    setDeviceVoice(next);
    try {
      await saveDeviceVoiceEnabled(next);
      return true;
    } catch (err) {
      setDeviceVoice(!next);
      setError(errorText(err, t`Could not save that preference`));
      return false;
    } finally {
      deviceVoiceSaveInFlight.current = false;
      deviceVoiceRevision.current++;
    }
  }

  async function toggleDeviceVoice() {
    if (pending !== null || !deviceVoiceReady) return;
    setPending("device-voice");
    setError(null);
    if (status) setLoadError(null);
    try {
      await saveDeviceVoice(!deviceVoice);
    } finally {
      setPending(null);
    }
  }

  async function chooseProvider(nextProvider: string) {
    if (pending !== null || !deviceVoiceReady) return;
    const wasDeviceVoice = deviceVoice;
    const previousProvider = provider;
    loadRevision.current++;
    setPending("voice");
    setError(null);
    if (status) setLoadError(null);
    try {
      if (deviceSettings && !(await saveDeviceVoice(false))) return;
      selectedProvider.current = nextProvider;
      setProvider(nextProvider);
      const cred = credentials.find((entry) => entry.provider === nextProvider);
      if (cred?.voiceId && status?.provider !== nextProvider) {
        try {
          const saved = await rpc("voice/setVoice", {
            voiceId: cred.voiceId,
            provider: nextProvider,
            scope,
          });
          setStatus(saved);
          await writeSaved(queryClient, voiceReads(target).status.queryKey, () => saved);
        } catch (err) {
          selectedProvider.current = previousProvider;
          setProvider(previousProvider);
          if (wasDeviceVoice && !(await saveDeviceVoice(true))) return;
          setError(errorText(err, t`Could not save that voice`));
          return;
        }
      }
      setVoiceId(cred?.voiceId ?? "");
      setVoices([]);
      try {
        await load(nextProvider);
      } catch (err) {
        // A refresh failure must not leave another provider's voices available.
        setVoices([]);
        setError(errorText(err, t`Could not load voice settings`));
      }
    } finally {
      setPending(null);
    }
  }

  const selected = catalog.find((entry) => entry.id === provider);
  const credential = credentials.find((entry) => entry.provider === provider);
  const hiddenSelfHosted =
    !catalog.some((entry) => entry.id === OPENAI_COMPATIBLE_PROVIDER_ID) &&
    credentials.some((entry) => entry.provider === OPENAI_COMPATIBLE_PROVIDER_ID);

  const keyless = selected?.id === "macos";
  const managesConnection = deviceSettings || !credential;
  const modelConnections =
    selected?.modelConnections?.filter((c) => c.id !== credential?.modelCredentialId) ?? [];

  async function connect(modelCredentialId?: string): Promise<boolean> {
    if (!selected || !(modelCredentialId || keyless)) return false;
    setPending("connect");
    setError(null);
    if (status) setLoadError(null);
    try {
      const connected = await rpc("voice/connect", {
        provider: selected.id,
        scope,
        apiKey: "",
        modelCredentialId,
        voiceId: voiceId || undefined,
      });
      // The mutation has succeeded even if the following read cannot reach the server.
      loadRevision.current++;
      const merge = (current: VoiceCredential[] = []) =>
        current.some((entry) => entry.provider === connected.provider)
          ? current.map((entry) => (entry.provider === connected.provider ? connected : entry))
          : [...current, connected];
      const savedStatus: VoiceStatus = {
        configured: true,
        ready: Boolean(connected.voiceId),
        transcribe: Boolean(selected.transcribe),
        provider: connected.provider,
        voiceId: connected.voiceId ?? "",
      };
      setStatus(savedStatus);
      // A replacement server or model can have a different set of voices.
      setVoices([]);
      setCredentials(merge);
      setVoiceId(connected.voiceId ?? "");
      edited.current.delete("voiceId");
      await Promise.all([
        writeSaved(queryClient, voiceReads(target).credentials.queryKey, merge),
        writeSaved(queryClient, voiceReads(target).status.queryKey, () => savedStatus),
        writeSaved(queryClient, voicesRead(target, connected.provider).queryKey, () => []),
      ]);
      await load(selected.id, { keepForm: true }).catch((err: unknown) =>
        setError(errorText(err, t`Could not load voice settings`)),
      );
      return true;
    } catch (err) {
      setError(errorText(err, t`Could not connect`));
      return false;
    } finally {
      setPending(null);
    }
  }

  async function disconnect(providerId = credential?.provider) {
    if (!providerId) return;
    setPending("disconnect");
    setError(null);
    if (status) setLoadError(null);
    try {
      try {
        await rpc("voice/disconnect", { provider: providerId });
      } catch (err) {
        setError(errorText(err, t`Could not disconnect`));
        return;
      }
      const drop = (current: VoiceCredential[] = []) =>
        current.filter((entry) => entry.provider !== providerId);
      loadRevision.current += 1;
      setCredentials(drop);
      if (providerId === selectedProvider.current) {
        setVoices([]);
        setVoiceId("");
      }
      await writeSaved(queryClient, voiceReads(target).credentials.queryKey, drop);
      await load(providerId).catch((err: unknown) => {
        if (!isCancelledError(err)) setError(errorText(err, t`Could not load voice settings`));
      });
    } finally {
      setPending(null);
    }
  }

  async function chooseVoice(nextVoiceId: string) {
    if (pending !== null) return;
    loadRevision.current++;
    setVoiceId(nextVoiceId);
    setPending("voice");
    setError(null);
    if (status) setLoadError(null);
    try {
      const saved = await rpc("voice/setVoice", {
        voiceId: nextVoiceId,
        provider: selected?.id,
        scope,
      });
      setStatus(saved);
      edited.current.delete("voiceId");
      // A cached revisit initializes the picker from credentials, not status.
      const merge = (current: VoiceCredential[] = []) =>
        current.map((entry) =>
          entry.provider === saved.provider ? { ...entry, voiceId: saved.voiceId } : entry,
        );
      setCredentials(merge);
      await Promise.all([
        writeSaved(queryClient, voiceReads(target).status.queryKey, () => saved),
        writeSaved(queryClient, voiceReads(target).credentials.queryKey, merge),
      ]);
      await load(selected?.id, { keepForm: true }).catch((err: unknown) =>
        setError(errorText(err, t`Could not load voice settings`)),
      );
    } catch (err) {
      setError(errorText(err, t`Could not save that voice`));
    } finally {
      setPending(null);
    }
  }

  async function testVoice() {
    setPending("test");
    setError(null);
    if (status) setLoadError(null);
    try {
      const ready = await speakText(t`Hi, this is how I'll sound when I read replies out loud.`, {
        scope,
      });
      if (!ready) {
        throw new Error(t`Connect a voice provider first.`);
      }
    } catch (err) {
      setError(errorText(err, t`Could not play a sample`));
    } finally {
      setPending(null);
    }
  }

  const providerChoices = [
    ...(deviceSettings ? [{ key: DEVICE_CHOICE, label: t`This device` }] : []),
    ...catalog.map((entry) => ({ key: entry.id, label: entry.name })),
  ];
  const failure = error ?? loadError;
  const shownError = error ?? (status ? loadError : null);

  return (
    <SafeAreaView edges={["bottom"]} style={styles.screen}>
      <ScrollView
        style={sideInsets}
        contentContainerStyle={styles.content}
        contentInsetAdjustmentBehavior="automatic"
      >
        {loading || !deviceVoiceReady ? <ActivityIndicator color={native.secondaryLabel} /> : null}
        {failure && !status ? (
          <LoadFailure
            message={failure}
            onRetry={() => {
              setLoadError(null);
              setLoading(true);
              open();
            }}
          />
        ) : shownError ? (
          <Text style={styles.error}>{shownError}</Text>
        ) : null}
        <Text style={styles.fieldLabel}>
          Il servizio vocale lo configura l’azienda. Puoi usare la voce locale o un modello vocale
          aziendale concesso.
        </Text>
        {providerChoices.length ? (
          <View style={styles.group}>
            <MenuPicker
              label={t`Provider`}
              disabled={pending !== null || !deviceVoiceReady}
              choices={providerChoices}
              value={deviceVoice ? DEVICE_CHOICE : provider}
              onChange={(key) => {
                if (key === (deviceVoice ? DEVICE_CHOICE : provider)) return;
                void (key === DEVICE_CHOICE ? toggleDeviceVoice() : chooseProvider(key));
              }}
            />
          </View>
        ) : null}
        {/* Connections belong to the account, so a space never removes them. */}
        {hiddenSelfHosted && scope === "account" ? (
          <NativeActionButton
            label={t`Disconnect Self-hosted`}
            prominence="quiet"
            disabled={pending !== null}
            onPress={() => void disconnect(OPENAI_COMPATIBLE_PROVIDER_ID)}
          />
        ) : null}
        {selected && deviceVoiceReady && !deviceVoice ? (
          <>
            {managesConnection ? (
              <VoiceModelConnectionActions
                choices={modelConnections}
                linked={Boolean(credential?.modelCredentialId)}
                disabled={pending !== null}
                onChoose={connect}
              />
            ) : null}
            {managesConnection && keyless && !credential ? (
              <NativeActionButton
                label="Attiva la voce locale"
                disabled={pending !== null}
                onPress={() => void connect()}
              />
            ) : null}
            {credential && scope === "account" ? (
              <NativeActionButton
                disabled={pending !== null}
                label={pending === "disconnect" ? t`Disconnecting…` : t`Disconnect`}
                onPress={() => void disconnect()}
                prominence="destructive"
              />
            ) : null}
            {voices.length ? (
              <View style={styles.group}>
                <MenuPicker
                  label={t`Voice`}
                  disabled={pending !== null}
                  choices={voices.map((voice) => ({ key: voice.id, label: voice.label }))}
                  value={voiceId}
                  onChange={(key) => void chooseVoice(key)}
                />
              </View>
            ) : credential && selected.freeformVoice ? (
              <>
                <Text style={styles.fieldLabel}>{t`Voice`}</Text>
                <TextInput
                  accessibilityLabel={t`Voice`}
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={pending === null}
                  value={voiceId}
                  onChangeText={edit("voiceId", setVoiceId)}
                  onBlur={() => {
                    const next = voiceId.trim();
                    if (next && next !== credential.voiceId) void chooseVoice(next);
                    else if (!next) {
                      edited.current.delete("voiceId");
                      setVoiceId(credential.voiceId);
                    }
                  }}
                  placeholderTextColor={native.tertiaryLabel}
                  style={styles.input}
                />
              </>
            ) : null}
          </>
        ) : null}
        {deviceSettings && (deviceVoice || status?.ready) ? (
          <NativeActionButton
            disabled={pending !== null}
            label={t`Hear a sample`}
            onPress={() => void testVoice()}
          />
        ) : null}
        {deviceSettings ? (
          <View style={styles.group}>
            <View style={styles.groupRow}>
              <View style={styles.rowCopy}>
                <Text style={styles.cardTitle}>{t`Call sounds`}</Text>
              </View>
              <NativeSwitch
                accessibilityLabel={t`Call sounds`}
                value={callSounds === true}
                disabled={callSounds === null}
                onValueChange={(next) => void toggleCallSounds(next)}
              />
            </View>
            <View style={[styles.groupRow, styles.groupDivider]}>
              <View style={styles.rowCopy}>
                <Text style={styles.cardTitle}>{t`Waiting sound`}</Text>
              </View>
              <NativeSwitch
                accessibilityLabel={t`Waiting sound`}
                value={waitSound === true}
                disabled={waitSound === null}
                onValueChange={(next) => void toggleWaitSound(next)}
              />
            </View>
            <View style={[styles.groupRow, styles.groupDivider]}>
              <View style={styles.rowCopy}>
                <Text style={styles.cardTitle}>{t`Call greeting`}</Text>
              </View>
              <NativeSwitch
                accessibilityLabel={t`Call greeting`}
                value={callGreeting === true}
                disabled={callGreeting === null}
                onValueChange={(next) => void toggleCallGreeting(next)}
              />
            </View>
            <View style={[styles.groupRow, styles.groupDivider]}>
              <View style={styles.rowCopy}>
                <Text style={styles.cardTitle}>{t`Detect call language automatically`}</Text>
              </View>
              <NativeSwitch
                accessibilityLabel={t`Detect call language automatically`}
                value={autoLanguage === true}
                disabled={autoLanguage === null}
                onValueChange={(next) =>
                  void saveCallPref(next, setAutoLanguage, saveCallAutoLanguage)
                }
              />
            </View>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
