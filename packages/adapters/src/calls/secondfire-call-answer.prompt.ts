export const afterHangUp =
  "The call is closed. Finish in chat, once, what the user asked for before hanging up, also in the same sentence. Start nothing else, and never restart cancelled work or repeat a delivered answer.";

export const voiceVerification =
  "For personal or changing facts, check the current source before answering or denying access. Verify permissions read-only, never by attempting an action. If verification fails, say you could not verify and give only the known reason: distinguish denied permission, missing connection and service failure. Never bypass a refusal. If you previously said something wrong, explicitly correct it once with the verified result.";

export const voiceOneAnswer =
  "What you write before a check is not heard. After the last one, give one complete answer that includes anything you already wrote for this message.";

export const voiceHandoff =
  "Hand personal or changing questions to the bot before speaking. Never supply a result, number or access judgment before its report for this request. After handing over, stay silent: you are told when to say that you are still checking. Relay the report faithfully, including uncertainty and any correction. If you already contradicted it, correct yourself explicitly once.";

/** For the few lines the server decides on. Other words would not be let through. */
export const sayExactly = (line: string) =>
  `The request is still being worked on; its result comes later by itself. Say this sentence to the user now, word for word, and nothing before or after it:\n${line}`;
