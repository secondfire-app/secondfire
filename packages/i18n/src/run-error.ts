import { i18n } from "@lingui/core";
import type { APP_LOCALE_LABELS, RunErrorTranslator } from "@rakazo/core";
import { MODEL_PROVIDER_NOT_ALLOWED_MESSAGE, UNAVAILABLE_SUBSCRIPTION_MESSAGE } from "@rakazo/core";

// The persisted identifier predates this catalog and is Italian. Keep it stable across restarts.
// This one-message catalog leaves the upstream source and existing translations untouched.
const retiredConnectionMessages: Record<keyof typeof APP_LOCALE_LABELS, string> = {
  it: UNAVAILABLE_SUBSCRIPTION_MESSAGE,
  en: "This connection is no longer available: use an API key",
  th: "This connection is no longer available: use an API key",
  de: "Diese Verbindung ist nicht mehr verfügbar: Verwende einen API-Schlüssel",
  es: "Esta conexión ya no está disponible: usa una clave API",
  fr: "Cette connexion n’est plus disponible : utilise une clé API",
  he: "החיבור הזה כבר לא זמין: יש להשתמש במפתח API",
  hi: "यह कनेक्शन अब उपलब्ध नहीं है: API कुंजी इस्तेमाल करें",
  ja: "この接続は利用できなくなりました。APIキーを使用してください",
  ko: "이 연결은 더 이상 사용할 수 없습니다. API 키를 사용하세요",
  nl: "Deze verbinding is niet meer beschikbaar: gebruik een API-sleutel",
  pl: "To połączenie nie jest już dostępne: użyj klucza API",
  "pt-BR": "Esta conexão não está mais disponível: use uma chave API",
  ru: "Это подключение больше недоступно: используйте ключ API",
  tr: "Bu bağlantı artık kullanılamıyor: bir API anahtarı kullan",
  vi: "This connection is no longer available: use an API key",
  "zh-CN": "此连接已不再可用：请使用 API 密钥",
  "zh-TW": "此連線已無法使用：請使用 API 金鑰",
};

/** Static descriptors keep shared run-error messages in Lingui extraction. */
export const translateRunError: RunErrorTranslator = (message, values) => {
  switch (message) {
    case MODEL_PROVIDER_NOT_ALLOWED_MESSAGE:
      return i18n._({
        id: "This provider or connection type is not allowed. Connect an allowed provider in Settings.",
        message:
          "This provider or connection type is not allowed. Connect an allowed provider in Settings.",
        values,
      });
    case UNAVAILABLE_SUBSCRIPTION_MESSAGE:
      return (
        retiredConnectionMessages[i18n.locale as keyof typeof APP_LOCALE_LABELS] ??
        retiredConnectionMessages.it
      );
    case "This connection's request limit is too small. Choose another model.":
      return i18n._({
        id: "This connection's request limit is too small. Choose another model.",
        message: "This connection's request limit is too small. Choose another model.",
        values,
      });
    case "Image input is not configured for this model.":
      return i18n._({
        id: "Image input is not configured for this model.",
        message: "Image input is not configured for this model.",
        values,
      });
    case "This model cannot read images. Choose a model that supports images.":
      return i18n._({
        id: "This model cannot read images. Choose a model that supports images.",
        message: "This model cannot read images. Choose a model that supports images.",
        values,
      });
    case "This model's image limit is {limit}. Send fewer images or choose another model.":
      return i18n._({
        id: "This model's image limit is {limit}. Send fewer images or choose another model.",
        message: "This model's image limit is {limit}. Send fewer images or choose another model.",
        values,
      });
    case "Your OpenRouter":
      return i18n._({ id: "Your OpenRouter", message: "Your OpenRouter", values });
    case "Your OpenAI":
      return i18n._({ id: "Your OpenAI", message: "Your OpenAI", values });
    case "Your Anthropic":
      return i18n._({ id: "Your Anthropic", message: "Your Anthropic", values });
    case "Your model provider":
      return i18n._({ id: "Your model provider", message: "Your model provider", values });
    case "Connect a model in Settings before running bots.":
      return i18n._({
        id: "Connect a model in Settings before running bots.",
        message: "Connect a model in Settings before running bots.",
        values,
      });
    case "The sign-in token expired or was revoked. Connect that model provider again.":
      return i18n._({
        id: "The sign-in token expired or was revoked. Connect that model provider again.",
        message: "The sign-in token expired or was revoked. Connect that model provider again.",
        values,
      });
    case "Connect your own API key in Models or choose Rakazo credits in Billing.":
      return i18n._({
        id: "Connect your own API key in Models or choose Rakazo credits in Billing.",
        message: "Connect your own API key in Models or choose Rakazo credits in Billing.",
        values,
      });
    case "The model provider returned an error.":
      return i18n._({
        id: "The model provider returned an error.",
        message: "The model provider returned an error.",
        values,
      });
    // Koala fork: the installation has no computer for its agents (see koala-no-computer.ts).
    case "This agent has no computer turned on in this installation. Ask for something that does not need a computer, or ask the administrator to turn computers on.":
      return i18n._({
        id: "This agent has no computer turned on in this installation. Ask for something that does not need a computer, or ask the administrator to turn computers on.",
        message:
          "This agent has no computer turned on in this installation. Ask for something that does not need a computer, or ask the administrator to turn computers on.",
        values,
      });
    case "{provider} is rate limiting requests. Try again shortly.":
      return i18n._({
        id: "{provider} is rate limiting requests. Try again shortly.",
        message: "{provider} is rate limiting requests. Try again shortly.",
        values,
      });
    case "{summary} Resets {date}.":
      return i18n._({
        id: "{summary} Resets {date}.",
        message: "{summary} Resets {date}.",
        values,
      });
    case "{provider} rejected the API key. Check your connection settings.":
      return i18n._({
        id: "{provider} rejected the API key. Check your connection settings.",
        message: "{provider} rejected the API key. Check your connection settings.",
        values,
      });
    case "{provider} can't run this model.":
      return i18n._({
        id: "{provider} can't run this model.",
        message: "{provider} can't run this model.",
        values,
      });
    case "{provider} denied access to this model.":
      return i18n._({
        id: "{provider} denied access to this model.",
        message: "{provider} denied access to this model.",
        values,
      });
    case "The model returned an unusable response. Try again.":
      return i18n._({
        id: "The model returned an unusable response. Try again.",
        message: "The model returned an unusable response. Try again.",
        values,
      });
    case "The model hit its output limit before finishing its reply.":
      return i18n._({
        id: "The model hit its output limit before finishing its reply.",
        message: "The model hit its output limit before finishing its reply.",
        values,
      });
    case "This model's context window is too small. Choose another model.":
      return i18n._({
        id: "This model's context window is too small. Choose another model.",
        message: "This model's context window is too small. Choose another model.",
        values,
      });
    case "This server's tool result does not fit the model. Turn off Keep tool results whole for that server, or choose another model.":
      return i18n._({
        id: "This server's tool result does not fit the model. Turn off Keep tool results whole for that server, or choose another model.",
        message:
          "This server's tool result does not fit the model. Turn off Keep tool results whole for that server, or choose another model.",
        values,
      });
    case "{provider} took too long to respond. Try again.":
      return i18n._({
        id: "{provider} took too long to respond. Try again.",
        message: "{provider} took too long to respond. Try again.",
        values,
      });
    case "{provider} couldn't be reached. Check that it's running.":
      return i18n._({
        id: "{provider} couldn't be reached. Check that it's running.",
        message: "{provider} couldn't be reached. Check that it's running.",
        values,
      });
    case "{provider} is overloaded right now. Try again in a moment.":
      return i18n._({
        id: "{provider} is overloaded right now. Try again in a moment.",
        message: "{provider} is overloaded right now. Try again in a moment.",
        values,
      });
    case "This conversation is too long for the model. Retrying won't help. Start a new chat or shorten your message.":
      return i18n._({
        id: "This conversation is too long for the model. Retrying won't help. Start a new chat or shorten your message.",
        message:
          "This conversation is too long for the model. Retrying won't help. Start a new chat or shorten your message.",
        values,
      });
    case "{provider} key hit its limit.":
      return i18n._({
        id: "{provider} key hit its limit.",
        message: "{provider} key hit its limit.",
        values,
      });
    case "{provider} key hit its daily limit.":
      return i18n._({
        id: "{provider} key hit its daily limit.",
        message: "{provider} key hit its daily limit.",
        values,
      });
    case "{provider} key hit its weekly limit.":
      return i18n._({
        id: "{provider} key hit its weekly limit.",
        message: "{provider} key hit its weekly limit.",
        values,
      });
    case "{provider} key hit its monthly limit.":
      return i18n._({
        id: "{provider} key hit its monthly limit.",
        message: "{provider} key hit its monthly limit.",
        values,
      });
    case "{provider} reached its credit limit.":
      return i18n._({
        id: "{provider} reached its credit limit.",
        message: "{provider} reached its credit limit.",
        values,
      });
    case "{provider} reached its daily credit limit.":
      return i18n._({
        id: "{provider} reached its daily credit limit.",
        message: "{provider} reached its daily credit limit.",
        values,
      });
    case "{provider} reached its weekly credit limit.":
      return i18n._({
        id: "{provider} reached its weekly credit limit.",
        message: "{provider} reached its weekly credit limit.",
        values,
      });
    case "{provider} reached its monthly credit limit.":
      return i18n._({
        id: "{provider} reached its monthly credit limit.",
        message: "{provider} reached its monthly credit limit.",
        values,
      });
    case "{provider} reached its spending limit.":
      return i18n._({
        id: "{provider} reached its spending limit.",
        message: "{provider} reached its spending limit.",
        values,
      });
    case "{provider} reached its daily spending limit.":
      return i18n._({
        id: "{provider} reached its daily spending limit.",
        message: "{provider} reached its daily spending limit.",
        values,
      });
    case "{provider} reached its weekly spending limit.":
      return i18n._({
        id: "{provider} reached its weekly spending limit.",
        message: "{provider} reached its weekly spending limit.",
        values,
      });
    case "{provider} reached its monthly spending limit.":
      return i18n._({
        id: "{provider} reached its monthly spending limit.",
        message: "{provider} reached its monthly spending limit.",
        values,
      });
    case "{summary} Your backup models also failed.":
      return i18n._({
        id: "{summary} Your backup models also failed.",
        message: "{summary} Your backup models also failed.",
        values,
      });
    case "{summary} No backup model was usable for this request.":
      return i18n._({
        id: "{summary} No backup model was usable for this request.",
        message: "{summary} No backup model was usable for this request.",
        values,
      });
    case "{summary} Backup models failed or were unavailable for this request.":
      return i18n._({
        id: "{summary} Backup models failed or were unavailable for this request.",
        message: "{summary} Backup models failed or were unavailable for this request.",
        values,
      });
    case "Something went wrong. Try again.":
      return i18n._({
        id: "Something went wrong. Try again.",
        message: "Something went wrong. Try again.",
        values,
      });
    default:
      return message;
  }
};
