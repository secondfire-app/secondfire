import type { DesktopMessages } from "../locale-catalogs.js";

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

const updateMessages = {
  "Checking for and downloading updates…": "Checking for and downloading updates…",
  OK: "OK",
  "{name} {version} is ready to install.": "{name} {version} is ready to install.",
  "{name} is up to date.": "{name} is up to date.",
};

const setupSentences = [
  "Set up Rakazo",
  "Welcome to Rakazo",
  "Choose where Rakazo runs.",
  "Quit Rakazo",
] as const;

function koalaShown(value: string): string {
  return value.replace(/rakazo/gi, "Koala Team");
}

export function withKoalaDesktopMessages(catalogs: Catalogs): Catalogs {
  const merged = { ...catalogs };
  for (const locale of Object.keys(translations) as (keyof Catalogs)[]) {
    const messages: Record<string, string> = {
      ...updateMessages,
      ...catalogs[locale],
      [unavailable]: translations[locale],
    };
    if (locale === "it") {
      for (const key of Object.keys(messages)) {
        const value = messages[key];
        if (value !== undefined && /rakazo/i.test(value)) messages[key] = koalaShown(value);
      }
    }
    for (const key of setupSentences) {
      const value = messages[key];
      if (value !== undefined) messages[key] = koalaShown(value);
    }
    const changeServer = messages["Change Rakazo Server…"];
    if (locale !== "it" && changeServer !== undefined) {
      messages["Change Rakazo Server…"] = koalaShown(changeServer);
    }
    merged[locale] = messages;
  }
  merged.it = {
    ...merged.it,
    "Checking for and downloading updates…": "Verifica e download degli aggiornamenti…",
    "{name} {version} is ready to install.": "{name} {version} è pronto per l’installazione.",
    "{name} is up to date.": "{name} è aggiornato",
    "Move Rakazo to Applications to install updates.":
      "Sposta Koala Team in Applicazioni per installare gli aggiornamenti.",
    "This update could not be verified. Reinstall Rakazo from a trusted download.":
      "Impossibile verificare questo aggiornamento. Reinstalla Koala Team da una fonte attendibile.",
    "Change Rakazo Server…": "Cambia server di Koala Team…",
  };
  return merged;
}
