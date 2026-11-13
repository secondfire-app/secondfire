/** @jsxRuntime automatic */
import type { TransactionalEmail } from "@rakazo/adapter-kit";
import { BRAND_FULL_NAME } from "@rakazo/contracts/brand";
import { Text } from "react-email";
import { emailText, greeting, message } from "./email.js";

export function welcomeEmail(
  user: { email: string; name: string },
  unsubscribeUrl: string,
  locale = "en",
): Promise<TransactionalEmail> {
  const say = emailText(locale);
  return message(
    user.email,
    locale,
    say("Welcome to Rakazo"),
    <>
      <Text>{greeting(say, user.name)}</Text>
      <Text>{say("Thanks for signing up for Rakazo.")}</Text>
      <Text>{say("Have any questions? Reply to this email.")}</Text>
      <Text>{BRAND_FULL_NAME}</Text>
    </>,
    unsubscribeUrl,
  );
}
