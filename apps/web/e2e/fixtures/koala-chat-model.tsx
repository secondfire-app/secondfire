import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { ChatModelOption, ChatModelView, ModelRoleChoice } from "@rakazo/contracts";
import { LogoAvatar } from "@rakazo/ui-web";
import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { activateUiLocale } from "../../src/lib/i18n";
import { Composer } from "../../src/pages/shell/composer";
import { ComposerModelPickerView } from "../../src/pages/shell/koala-composer-model";
import "../../src/styles.css";

// Invented data, actual composer and picker. No backend or provider is contacted.
await activateUiLocale("it");
const params = new URLSearchParams(location.search);
document.documentElement.dataset.theme = params.get("theme") === "dark" ? "dark" : "light";
const scenario = params.get("scenario");
const model = (id: string, name: string, provider: string, effort = true): ChatModelOption => ({
  modelId: id,
  name,
  provider,
  credentialId: provider,
  thinkingLevel: effort ? "high" : null,
  thinkingLevels: effort ? ["low", "medium", "high", "max"] : [],
});
const sonnet = model("sonnet", "Sonnet 4.6", "claude");
const opus = model("opus", "Opus 4.5", "claude");
const initial: ChatModelView = {
  choice: sonnet,
  effective: sonnet,
  defaultModel: sonnet,
  pinned: null,
  noticeId: null,
  unavailableModel: null,
  connections: [
    {
      id: "claude",
      label: "Claude",
      models: [opus, sonnet, model("haiku", "Haiku 4.5", "claude", false)],
    },
    {
      id: "chatgpt",
      label: "ChatGPT",
      models: [model("gpt", "GPT-5.1", "chatgpt"), model("mini", "GPT-5.1 mini", "chatgpt", false)],
    },
    { id: "grok", label: "Grok", models: [model("grok", "Grok 4", "grok")] },
  ],
};
if (scenario === "pinned" || scenario === "effort") {
  initial.pinned = {
    agentName: "Legale",
    modelName: opus.name,
    effortFixed: scenario === "pinned",
  };
  initial.effective = opus;
}
if (scenario === "empty") {
  initial.connections = [];
  initial.effective = null;
  initial.choice = null;
}
if (scenario === "many")
  initial.connections[0]!.models.push(
    ...Array.from({ length: 9 }, (_, i) =>
      model(`invented-${i}`, `Modello di prova ${i + 1}`, "claude"),
    ),
  );
if (scenario === "notice") {
  initial.unavailableModel = "Sonnet 4.5";
  initial.noticeId = "invented-notice";
}
if (scenario === "unavailable") {
  initial.choice = { ...sonnet, modelId: "temporarily-missing" };
  initial.unavailableChoice = {
    ...sonnet,
    ...initial.choice,
    name: "Modello preferito",
    thinkingLevels: [],
  };
  initial.effective = initial.defaultModel;
}
if (scenario === "effort-only") {
  initial.effortFixed = true;
  initial.effective = { ...sonnet, thinkingLevel: "low" };
  initial.defaultModel = initial.effective;
}
function Fixture() {
  const [value, setValue] = useState(initial);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const choose = (choice: ModelRoleChoice | null) => {
    const entry = value.connections
      .flatMap((connection) => connection.models)
      .find(
        (entry) => entry.modelId === choice?.modelId && entry.credentialId === choice?.credentialId,
      );
    setValue({
      ...value,
      choice,
      unavailableChoice: null,
      effective:
        choice && entry ? { ...entry, thinkingLevel: choice.thinkingLevel } : value.defaultModel,
    });
  };
  return (
    <main className="relative flex h-dvh flex-col bg-background text-foreground">
      <div className="mx-auto mt-4 flex items-center gap-2 rounded-full border border-border bg-muted px-3 py-2">
        <LogoAvatar avatarValue="#3b82f6" size={24} motion={false} />
        <span className="font-medium">Legale</span>
      </div>
      <div className="mt-auto max-w-[56%] rounded-2xl bg-muted p-4 text-body-lg max-sm:max-w-[85%] sm:mx-6">
        Ho letto il contratto di assistenza. Vuoi che controlli anche le penali di consegna?
      </div>
      <Composer
        draftKey="invented-chat-model"
        activeName="Legale"
        enterToSend
        running={false}
        pendingAttachments={[]}
        attachmentNotice={null}
        sendError={null}
        onOpenModels={() => {}}
        onOpenConnections={() => {}}
        onOpenBilling={() => {}}
        runError={null}
        runErrorId={null}
        onRunErrorPresented={() => {}}
        onDismissError={() => {}}
        sending={false}
        fileInputRef={fileInputRef}
        onAttachmentPick={() => false}
        onRemoveAttachment={() => {}}
        onSend={async () => true}
        onStop={async () => {}}
        artifactTarget={{ botId: "invented-agent" }}
        dictationTranscribe
        dictationServerOnly
        modelPicker={
          params.has("baseline") ? undefined : (
            <ComposerModelPickerView
              value={value}
              activeName="Legale"
              group={scenario === "group"}
              onChoose={choose}
              onAcknowledge={() => setValue({ ...value, noticeId: null, unavailableModel: null })}
              onOpenSettings={() => {}}
            />
          )
        }
      />
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <I18nProvider i18n={i18n}>
    <Fixture />
  </I18nProvider>,
);
