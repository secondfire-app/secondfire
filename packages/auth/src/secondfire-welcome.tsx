import { Text } from "./email-elements.js";
import { emailText, greeting, message } from "./email.js";
import { emailCopy } from "./email-copy/deployment-copy.js";

/** The deployment supplies the copy. Do not send people to another product's apps or channels. */
export function secondfireWelcome(
  user: { email: string; name: string },
  unsubscribeUrl: string,
  locale: string,
) {
  const copy = emailCopy("welcome", locale);
  return message(
    user.email,
    locale,
    copy("subject"),
    <>
      <Text>{greeting(emailText(locale), user.name)}</Text>
      <Text>{copy("intro")}</Text>
      <Text style={{ marginTop: "28px" }}>{copy("closing")}</Text>
      <Text>{copy("signature")}</Text>
    </>,
    unsubscribeUrl,
    { src: "https://secondfire.app/secondfire/welcome.jpg", alt: "Secondfire" },
  );
}
