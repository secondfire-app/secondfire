import { t } from "@lingui/core/macro";

// Live closures carry the server message without the RPC error code.
export function voiceServiceErrorText(message: unknown): string | undefined {
  switch (message) {
    case "ChatGPT didn't accept the sign-in. Sign in with ChatGPT again in Models settings.":
    case "Connect OpenAI Codex in Models settings.":
    case "Connect ChatGPT in Models settings.":
    case "ChatGPT didn't accept the Models connection for voice. Paste an API key.":
    case "OpenAI Codex didn't accept the Models connection for voice. Disconnect and paste an API key.":
    case "ChatGPT rejected that key. Check the key and that it has speech permissions.":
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
}

export function liveVoiceErrorText(message?: string): string | undefined {
  if (!message) return undefined;
  return voiceServiceErrorText(message) ?? t`The voice call failed. Try calling again.`;
}
