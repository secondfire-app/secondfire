import type { DesktopMessages } from "../locale-catalogs.js";
import { freefallMessages } from "./secondfire-freefall.js"; // SECONDFIRE: freefall-engine
import {
  profileMigrationEnglish,
  profileMigrationItalian,
} from "./secondfire-profile-migration.js";
import { unaskedReadMessages } from "./secondfire-unasked-read.js"; // SECONDFIRE: mac-reads
import { windowWatchMessages } from "./secondfire-window-watch.js";

const unavailable = "This computer is unavailable because no local images are configured.";
const translations = {
  ar: "هذا الكمبيوتر غير متاح لعدم إعداد أي صور محلية.",
  de: "Dieser Computer ist nicht verfügbar, da keine lokalen Images konfiguriert sind.",
  es: "Este equipo no está disponible porque no hay imágenes locales configuradas.",
  fr: "Cet ordinateur est indisponible, car aucune image locale n’est configurée.",
  he: "מחשב זה אינו זמין כי האימג׳ים המקומיים לא הוגדרו.",
  hi: "यह कंप्यूटर उपलब्ध नहीं है क्योंकि कोई स्थानीय इमेज कॉन्फ़िगर नहीं है।",
  id: "Komputer ini tidak tersedia karena tidak ada image lokal yang dikonfigurasi.",
  it: "Questo computer non è disponibile perché non sono configurate immagini locali.",
  ja: "ローカルイメージが設定されていないため、このコンピューターは使用できません。",
  ko: "로컬 이미지가 구성되지 않아 이 컴퓨터를 사용할 수 없습니다.",
  nl: "Deze computer is niet beschikbaar omdat er geen lokale images zijn geconfigureerd.",
  pl: "Ten komputer jest niedostępny, ponieważ nie skonfigurowano żadnych lokalnych obrazów.",
  "pt-BR": "Este computador não está disponível porque nenhuma imagem local foi configurada.",
  ru: "Этот компьютер недоступен, поскольку локальные образы не настроены.",
  th: "คอมพิวเตอร์เครื่องนี้ไม่พร้อมใช้งานเนื่องจากยังไม่ได้กำหนดค่าอิมเมจในเครื่อง",
  tr: "Yerel imajlar yapılandırılmadığı için bu bilgisayar kullanılamıyor.",
  uk: "Цей комп’ютер недоступний, оскільки локальні образи не налаштовано.",
  vi: "Máy tính này không khả dụng vì chưa thiết lập image cục bộ.",
  "zh-CN": "未配置本地镜像，无法使用此计算机。",
  "zh-TW": "未設定本機映像，無法使用這部電腦。",
};

type Catalogs = Record<keyof typeof translations, DesktopMessages>;

const pairingItalian = {
  "Cannot access Keychain. Unlock your login keychain, try again and allow access when asked.":
    "Non riesco ad accedere al Portachiavi. Sblocca il portachiavi di login, riprova e consenti l’accesso quando richiesto.",
  "Secure storage is unavailable. Unlock it and try again.":
    "L’archivio sicuro non è disponibile. Sbloccalo e riprova.",
  "Your session expired. Sign in again and retry.":
    "L’accesso è scaduto. Accedi di nuovo e riprova.",
  "Cannot reach the server. Check your connection and try again.":
    "Non riesco a raggiungere il server. Controlla la connessione e riprova.",
  "The server refused the connection. Ask your administrator to check access.":
    "Il server ha rifiutato il collegamento. Chiedi a chi lo gestisce di verificare i permessi.",
  "Cannot update access on this computer. Check disk space and permissions and try again.":
    "Non riesco a cambiare l’accesso su questo computer. Controlla lo spazio libero e i permessi, poi riprova.",
};
const pairingEnglish = Object.fromEntries(Object.keys(pairingItalian).map((text) => [text, text]));

const updateMessages = {
  "Checking for and downloading updates…": "Checking for and downloading updates…",
  OK: "OK",
  "{name} {version} is ready to install.": "{name} {version} is ready to install.",
  "{name} is up to date.": "{name} is up to date.",
};

export function withSecondfireDesktopMessages(catalogs: Catalogs): Catalogs {
  const merged = { ...catalogs };
  for (const locale of Object.keys(translations) as (keyof Catalogs)[]) {
    const messages: Record<string, string> = {
      ...updateMessages,
      ...(locale === "it" ? pairingItalian : pairingEnglish),
      ...(locale === "it" ? profileMigrationItalian : profileMigrationEnglish),
      ...freefallMessages(locale), // SECONDFIRE: freefall-engine
      ...catalogs[locale],
      ...windowWatchMessages[locale],
      ...unaskedReadMessages[locale], // SECONDFIRE: mac-reads
      [unavailable]: translations[locale],
    };
    for (const [key, value] of Object.entries(messages)) {
      messages[key] = value
        .replaceAll("rakazo.example.com", "secondfire.app")
        .replace(/rakazo/gi, "Secondfire");
    }
    merged[locale] = messages;
  }
  merged.it = {
    ...merged.it,
    "Checking for and downloading updates…": "Verifica e download degli aggiornamenti…",
    "{name} {version} is ready to install.": "{name} {version} è pronto per l’installazione.",
    "{name} is up to date.": "{name} è aggiornato",
    "Move Rakazo to Applications to install updates.":
      "Sposta Secondfire in Applicazioni per installare gli aggiornamenti.",
    "This update could not be verified. Reinstall Rakazo from a trusted download.":
      "Impossibile installare questo aggiornamento automaticamente. Scarica e reinstalla Secondfire dal file di installazione.",
    "Change Rakazo Server…": "Cambia server di Secondfire…",
  };
  return merged;
}
