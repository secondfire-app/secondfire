/** @jsxRuntime automatic */
import type { TransactionalEmail } from "@secondfire/adapter-kit";
import { Text } from "react-email";
import { Button, FinePrint, message } from "./email.js";
import { secondfireDisplayCopy } from "./secondfire-copy.js";

const IT_COPY: Readonly<Record<string, string>> = {
  "Verify your new Secondfire email": "Verifica il tuo nuovo indirizzo email di Secondfire",
  "Confirm your new email address to update your Secondfire account:":
    "Conferma il tuo nuovo indirizzo email per aggiornare il tuo account Secondfire:",
  "Verify new email": "Verifica nuova email",
  "Your current email address stays active until you confirm this link.":
    "Il tuo indirizzo email attuale resta attivo finché non confermi questo link.",
  "This link expires in one hour. If you did not request this change, ignore this email.":
    "Questo link scade tra un'ora. Se non hai richiesto questa modifica, ignora questa email.",
};

function copyFor(locale: string) {
  const catalog = locale.toLowerCase().startsWith("it") ? IT_COPY : undefined;
  return (text: string) => secondfireDisplayCopy(catalog?.[text] ?? text);
}

/** Verification email sent to the new address before an account email change takes effect. */
export function emailChangeVerificationEmail(
  newEmail: string,
  url: string,
  locale = "en",
): Promise<TransactionalEmail> {
  const copy = copyFor(locale);
  return message(
    newEmail,
    locale,
    copy("Verify your new Secondfire email"),
    <>
      <Text>{copy("Confirm your new email address to update your Secondfire account:")}</Text>
      <Button href={url}>{copy("Verify new email")}</Button>
      <Text>{copy("Your current email address stays active until you confirm this link.")}</Text>
      <FinePrint>
        {copy(
          "This link expires in one hour. If you did not request this change, ignore this email.",
        )}
      </FinePrint>
    </>,
  );
}
