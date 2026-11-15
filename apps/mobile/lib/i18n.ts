import type { Messages } from "@lingui/core";
import { i18n } from "@lingui/core";
import { withBrandName } from "@rakazo/contracts/brand";
import { registerTestLocaleReset } from "@rakazo/core/test-locale";
import { messages as de } from "@rakazo/i18n/locales/de/messages.po";
import { messages as en } from "@rakazo/i18n/locales/en/messages.po";
import { messages as es } from "@rakazo/i18n/locales/es/messages.po";
import { messages as fr } from "@rakazo/i18n/locales/fr/messages.po";
import { messages as he } from "@rakazo/i18n/locales/he/messages.po";
import { messages as hi } from "@rakazo/i18n/locales/hi/messages.po";
import { messages as it } from "@rakazo/i18n/locales/it/messages.po";
import { messages as ja } from "@rakazo/i18n/locales/ja/messages.po";
import { messages as ko } from "@rakazo/i18n/locales/ko/messages.po";
import { messages as nl } from "@rakazo/i18n/locales/nl/messages.po";
import { messages as pl } from "@rakazo/i18n/locales/pl/messages.po";
import { messages as ptBR } from "@rakazo/i18n/locales/pt-BR/messages.po";
import { messages as ru } from "@rakazo/i18n/locales/ru/messages.po";
import { messages as tr } from "@rakazo/i18n/locales/tr/messages.po";
import { messages as zhCN } from "@rakazo/i18n/locales/zh-CN/messages.po";
import { messages as zhTW } from "@rakazo/i18n/locales/zh-TW/messages.po";
import { useSyncExternalStore } from "react";
import { localeScope } from "./koala-locale-scope";
import { installPluralRules } from "./plural-rules";
import type { UiLocale } from "./ui-locale";
import { htmlLangForLocale, normalizeUiLocale, UI_LOCALE_STORAGE_KEY } from "./ui-locale";

const catalogs: Record<UiLocale, Messages> = {
  en,
  "zh-CN": zhCN,
  "zh-TW": zhTW,
  ru,
  de,
  nl,
  ja,
  es,
  pl,
  it,
  fr,
  he,
  hi,
  ko,
  "pt-BR": ptBR,
  tr,
};

installPluralRules();
i18n.load(withBrandName(catalogs));
i18n.activate("it");

let activeLocale: UiLocale = "it";
let explicitLocale: UiLocale | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function subscribeI18n(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** A local choice, excluding defaults and an account language adopted at sign-in. */
export function getExplicitUiLocale(): UiLocale | null {
  return explicitLocale;
}

export function getActiveUiLocale(): UiLocale {
  return activeLocale;
}

export function dateLocaleForUi(locale: UiLocale = activeLocale): string {
  return locale === "en" ? "en-US" : htmlLangForLocale(locale);
}

/** The app language, re-rendering when it changes. Strings come from Lingui's `useLingui`. */
export function useUiLocale(): UiLocale {
  return useSyncExternalStore(subscribeI18n, getActiveUiLocale, getActiveUiLocale);
}

export function activateUiLocale(locale: UiLocale): UiLocale {
  activeLocale = locale;
  i18n.activate(locale);
  emit();
  return locale;
}

async function applyDirection(locale: UiLocale): Promise<void> {
  try {
    // Direction follows the active UI locale only (all supported locales are LTR), never the
    // device language. Applying device RTL here would fight this and reload-loop.
    const { applyMobileUiDirection } = await import("./ui-direction");
    applyMobileUiDirection(htmlLangForLocale(locale));
  } catch {
    // Tests and some hosts have no native direction APIs.
  }
}

/** The device's preferred language (`es-CL`), from Expo where it loads, else from Intl. */
export async function deviceLanguage(): Promise<string | null> {
  // Lazy: nearly every module imports i18n, including ones evaluated without native modules.
  try {
    const localization = await import("expo-localization");
    const tag = localization.getLocales()[0]?.languageTag;
    if (typeof tag === "string" && tag) return tag;
  } catch {
    // Keep Intl fallback.
  }
  try {
    const IntlRef = globalThis.Intl;
    return IntlRef?.DateTimeFormat().resolvedOptions().locale || null;
  } catch {
    return null;
  }
}

export async function bootstrapI18n(): Promise<UiLocale> {
  localeScope.setUser(null);
  explicitLocale = null;
  activateUiLocale("it");
  await applyDirection("it");
  return "it";
}

localeScope.subscribe(() => {
  explicitLocale = null;
  activateUiLocale("it");
  void applyDirection("it");
});

export async function persistUiLocale(locale: UiLocale, key = localeScope.key()): Promise<void> {
  if (!key) return;
  try {
    const SecureStore = await import("expo-secure-store");
    await SecureStore.setItemAsync(key, locale);
  } catch {
    // Ignore SecureStore failures; in-memory locale still applies.
  }
}

/** Serialize SecureStore writes so rapid picker taps apply in order (last wins). */
let uiLocaleWriteChain: Promise<void> = Promise.resolve();

export async function setUiLocale(locale: UiLocale): Promise<UiLocale> {
  const key = localeScope.key();
  if (!key) return activateUiLocale("it");
  const generation = localeScope.generation();
  explicitLocale = locale;
  const write = uiLocaleWriteChain.then(async () => {
    await persistUiLocale(locale, key);
    if (generation !== localeScope.generation()) return activeLocale;
    activateUiLocale(locale);
    await applyDirection(locale);
    return locale;
  });
  uiLocaleWriteChain = write.then(
    () => undefined,
    () => undefined,
  );
  return write;
}

/** Clear after queued picker writes, so sign-out cannot leave a choice for another person. */
export async function clearUiLocaleChoice(): Promise<boolean> {
  localeScope.setUser(null);
  explicitLocale = null;
  const write = uiLocaleWriteChain.then(async () => {
    const SecureStore = await import("expo-secure-store");
    try {
      await SecureStore.deleteItemAsync(UI_LOCALE_STORAGE_KEY);
      return true;
    } catch {
      try {
        await SecureStore.setItemAsync(UI_LOCALE_STORAGE_KEY, "");
        return true;
      } catch {
        return false;
      }
    }
  });
  uiLocaleWriteChain = write.then(
    () => undefined,
    () => undefined,
  );
  return write;
}

/** Account adoption changes the display without turning it into a local choice. */
export async function adoptAccountUiLocale(
  saved: string | null,
  userId: string,
  server: string,
): Promise<void> {
  localeScope.setUser(userId, server);
  const generation = localeScope.generation();
  const key = localeScope.key();
  let stored: string | null = null;
  if (!saved && key) {
    try {
      const SecureStore = await import("expo-secure-store");
      stored = await SecureStore.getItemAsync(key);
    } catch {
      // Storage is optional; the server or Italian default still applies.
    }
  }
  if (generation !== localeScope.generation()) return;
  explicitLocale = stored ? normalizeUiLocale(stored) : null;
  const locale = saved ? normalizeUiLocale(saved) : (explicitLocale ?? "it");
  activateUiLocale(locale);
  await applyDirection(locale);
}

/** Test-only: set the in-memory locale without I/O. */
export function resetI18nForTests(locale: UiLocale = "en"): void {
  localeScope.setUser(null);
  explicitLocale = null;
  activeLocale = locale;
  i18n.activate(locale);
  uiLocaleWriteChain = Promise.resolve();
  emit();
}

registerTestLocaleReset(() => resetI18nForTests());
