import { ph, t } from "@lingui/core/macro";

// Live closures carry the server message without the RPC error code.
export function voiceServiceErrorText(message: unknown): string | undefined {
  switch (message) {
    case "A phone call is using this voice. End it, then try again.":
      return t`A phone call is using this voice. End it, then try again.`;
    case "Could not confirm Stop. Check the chat and press Stop again.":
      return t`Could not confirm Stop. Check the chat and press Stop again.`;
    case "This model connection keeps zero data retention, which voice can't enforce. Add a separate key.":
      return t`This model connection keeps zero data retention, which voice can't enforce. Add a separate key.`;
    case "The call ended while you were disconnected. Anything still being worked on will appear in the chat.":
      return t`The call ended while you were disconnected. Anything still being worked on will appear in the chat.`;
    case "Live voice is only available in one-to-one bot chats.":
      return t`Live voice is only available in one-to-one bot chats.`;
    case "You no longer have access to this chat.":
      return t`You no longer have access to this chat.`;
    case "Check the chat before continuing this call.":
      return t`Check the chat before continuing this call.`;
    case "Screen control is unavailable.":
      return t`Screen control is unavailable.`;
    case "Live control is unavailable on this computer.":
      return t`Live control is unavailable on this computer.`;
    case "Stop teaching first":
      return t`Stop teaching first`;
    case "Allow voice audio sharing before starting a live call.":
      return t`Allow voice audio sharing before starting a live call.`;
    case "Your configured voice provider does not support live speech-to-speech.":
      return t`Your configured voice provider does not support live speech-to-speech.`;
    case "Live voice is unavailable. The call will continue in turns.":
      return t({
        id: "qWe11E",
        message: "Live voice is unavailable. The call will continue in turns.",
      });
    case "ChatGPT didn't accept the sign-in. Sign in with ChatGPT again in Models settings.":
    case "Sign in to ChatGPT again in Models settings.":
      return t`Sign in to ChatGPT again in Models settings.`;
    case "Couldn't use the ChatGPT connection from Models. Try again.":
    case "Couldn't use the OpenAI Codex connection from Models. Try again.":
      return t`Could not connect to ChatGPT. Try again or sign in again in Models settings.`;
    case "Your ChatGPT plan has no voice time left for now. Try again later, or choose another call model in Voice settings.":
      return t`You’ve used all your ChatGPT voice time. Try later or choose another model in Voice settings.`;
    case "ChatGPT refused the call. Your plan may not include GPT Live, or its voice time is used up. Choose another call model in Voice settings.":
      return t`ChatGPT declined the call. Your plan may not include GPT Live or you may be out of voice time. Choose another model in Voice settings.`;
    case "This server couldn't keep an audio connection to ChatGPT. Its network may block outgoing UDP traffic.":
      return t`The audio connection to ChatGPT was lost. Ask the server administrator to check the network.`;
    case "Call duration limit reached.":
    case "The call reached the longest time the voice service allows.":
      return t`The call reached its time limit.`;
    case "The voice service ended the call because of its content rules.":
      return t`The voice service ended the call because of its content rules.`;
    case "The voice service ended the call.":
      return t`The voice service ended the call.`;
    case "The voice service is not responding. Try again in a moment.":
    case "The voice service did not start the call in time.":
      return t`The voice service is not responding. Try again in a moment.`;
    case "The voice service has reached its request limit. Try again later.":
      return t`The voice service is busy. Try again later.`;
    case "GPT Live is only available for calls in the app.":
    case "ChatGPT voice is only available for live calls in the app.":
      return t`ChatGPT voice is only available for live calls in the app.`;
    case "Your voice settings changed during the call. Start a new call to use them.":
      return t`Start a new call to use the updated voice settings.`;
  }
  if (typeof message !== "string") return undefined;
  const model =
    /^This OpenAI account has no access to (.+)\. Choose another call model in Voice settings, or use another key\.$/.exec(
      message,
    )?.[1];
  if (model)
    return t`This OpenAI account has no access to ${ph({ model })}. Choose another call model in Voice settings, or use another key.`;
  const providers = /^Connect a realtime voice provider \((.+)\) in Voice settings\.$/.exec(
    message,
  )?.[1];
  if (providers)
    return t`Connect a realtime voice provider (${ph({ providers })}) in Voice settings.`;

  const connection = /^Connect (.+) in Models settings( first)?\.$/.exec(message);
  if (connection?.[1]) {
    const provider = connection[1];
    if (provider === "ChatGPT" || provider === "OpenAI Codex")
      return t`Sign in to ChatGPT again in Models settings.`;
    if (connection[2]) return t`Connect ${ph({ provider })} in Models settings first.`;
  }
  const credit = /^(.+) says this account is out of credit\.$/.exec(message);
  if (credit?.[1]) {
    const provider = credit[1];
    return t`${ph({ provider })} says this account is out of credit.`;
  }
  const rejected =
    /^(.+) rejected that key\. Check the key and that it has speech permissions\.$/.exec(message);
  const linked =
    /^(.+) didn't accept the Models connection for voice\. (Disconnect and paste|Paste) an API key\.$/.exec(
      message,
    );
  const provider = rejected?.[1] ?? linked?.[1];
  if (!provider) return undefined;
  if (provider === "ChatGPT" || provider === "OpenAI Codex")
    return t`Sign in to ChatGPT again in Models settings.`;
  if (rejected)
    return t`${ph({ provider })} rejected that key. Check the key and that it has speech permissions.`;
  if (linked?.[2] === "Disconnect and paste")
    return t`${ph({ provider })} didn't accept the Models connection for voice. Disconnect and paste an API key.`;
  return t`${ph({ provider })} didn't accept the Models connection for voice. Paste an API key.`;
}

export function liveVoiceErrorText(message?: string): string | undefined {
  if (!message) return undefined;
  return voiceServiceErrorText(message) ?? message;
}
