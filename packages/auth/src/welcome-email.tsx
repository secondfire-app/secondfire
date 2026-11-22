/** @jsxRuntime automatic */
import type { TransactionalEmail } from "@rakazo/adapter-kit";
import { BRAND_FULL_NAME } from "@rakazo/contracts/brand";
import { Text } from "react-email";
import { emailText, greeting, message } from "./email.js";
import { emailCopy } from "./email-copy/deployment-copy.js";

export function welcomeEmail(
  user: { email: string; name: string },
  unsubscribeUrl: string,
  locale = "it",
): Promise<TransactionalEmail> {
  const say = emailText(locale);
  const copy = emailCopy("welcome", locale);
  return message(
    user.email,
    locale,
    copy("subject"),
    <>
      <Text>{greeting(say, user.name)}</Text>
      <Text>{copy("intro")}</Text>
      <Text>{BRAND_FULL_NAME}</Text>
    </>,
    unsubscribeUrl,
  );
}
