import { t } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";
import type { BotAvatarSet, KoalaAppearance } from "@rakazo/contracts";
import {
  BOT_COLOR_LIST,
  convertKoalaAppearance,
  DEFAULT_KOALA_APPEARANCE,
} from "@rakazo/contracts";
import { koalaAppearanceLabels } from "@rakazo/i18n/koala-appearance";
import { BotLookPicker, KoalaSurpriseButton } from "./koala-appearance-picker";
import { useKoalaRoster } from "./koala-roster";

export { BotLookPicker } from "./koala-appearance-picker";

import { botLookState } from "@rakazo/core";
import {
  BotAvatar,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  defaultBotAvatarValue,
  Tabs,
  TabsContent,
} from "@rakazo/ui-web";
import { Button } from "@rakazo/ui-web/components/ui/button";
import { Pencil, Upload } from "lucide-react";
import type { ClipboardEvent, DragEvent } from "react";
import { useRef, useState } from "react";

export interface AvatarStudioPopoverProps {
  value: string;
  identity?: string;
  name?: string;
  koalaAppearance?: KoalaAppearance;
  status?: string;
  avatarSet?: BotAvatarSet;
  size?: number;
  onChange: (
    value: string,
    avatarSet?: BotAvatarSet,
    koalaAppearance?: KoalaAppearance,
  ) => void | Promise<void>;
  disabled?: boolean;
}

/** Koala fork: a saved look as this version draws it; a value it does not know is the starting koala. */
function savedAppearance(appearance: KoalaAppearance | undefined): KoalaAppearance {
  return appearance ? convertKoalaAppearance(appearance) : DEFAULT_KOALA_APPEARANCE;
}

// off-scale: the approved compact photo action specifies a 12.5 px label.
const uploadButtonClass = "mt-3 rounded-sm text-[12.5px] text-foreground";

export function KoalaAppearanceEditor({
  value,
  identity,
  name,
  koalaAppearance,
  status,
  avatarSet = "rakazo",
  size = 72,
  onChange,
  disabled = false,
}: AvatarStudioPopoverProps) {
  const [open, setOpen] = useState(false);
  const [draftColor, setDraftColor] = useState(defaultBotAvatarValue(value));
  const [draftPhoto, setDraftPhoto] = useState<string | null>(
    botLookState(value).photo ? value : null,
  );
  const [draftAppearance, setDraftAppearance] = useState(savedAppearance(koalaAppearance));
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(false);
  const labels = koalaAppearanceLabels();
  const roster = useKoalaRoster(identity);
  const colorDef = BOT_COLOR_LIST.find(
    (option) => option.hex.toLowerCase() === draftColor.toLowerCase(),
  );
  function openEditor() {
    setDraftColor(defaultBotAvatarValue(value));
    setDraftPhoto(botLookState(value).photo ? value : null);
    setDraftAppearance(savedAppearance(koalaAppearance));
    setActiveTab("bot");
    setSaveError(false);
    setOpen(true);
  }
  async function save() {
    setSaving(true);
    setSaveError(false);
    try {
      await onChange(draftPhoto ?? draftColor, "rakazo", draftAppearance);
      setOpen(false);
    } catch {
      setSaveError(true);
    } finally {
      setSaving(false);
    }
  }

  const [activeTab, setActiveTab] = useState<"bot" | "upload">("bot");
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function restoreDefaultAvatar() {
    setDraftPhoto(null);
    setDraftColor(defaultBotAvatarValue(value));
  }

  function processImageFile(file: File) {
    if (!file.type.startsWith("image/")) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const src = event.target?.result as string;
      if (!src) return;
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d");
        const targetSize = 256;
        canvas.width = targetSize;
        canvas.height = targetSize;
        if (!ctx) return;

        ctx.beginPath();
        ctx.arc(targetSize / 2, targetSize / 2, targetSize / 2, 0, Math.PI * 2);
        ctx.clip();

        const minDim = Math.min(img.width, img.height);
        const sx = (img.width - minDim) / 2;
        const sy = (img.height - minDim) / 2;
        ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, targetSize, targetSize);

        setDraftPhoto(canvas.toDataURL("image/webp", 0.9));
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  }

  function handleDrop(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    setDragOver(false);
    const file = event.dataTransfer.files?.[0];
    if (file) processImageFile(file);
  }

  function handlePaste(event: ClipboardEvent<HTMLButtonElement>) {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      if (!item?.type.startsWith("image/")) continue;
      const file = item.getAsFile();
      if (file) {
        processImageFile(file);
        break;
      }
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={openEditor}
        className="group relative cursor-pointer rounded-2xl outline-none transition-transform hover:scale-[1.03] focus-visible:ring-2 focus-visible:ring-ring"
        aria-label={t`Customize bot avatar`}
        data-testid="avatar-studio-trigger"
      >
        <BotAvatar
          color={value}
          identity={identity}
          size={size}
          status={status}
          avatarSet={avatarSet}
          koalaAppearance={koalaAppearance}
        />
        <div className="absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full border border-border bg-background text-foreground shadow-md opacity-0 transition group-hover:scale-110 group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100">
          <Pencil size={12} strokeWidth={2.2} />
        </div>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          showCloseButton={false}
          className="max-h-[calc(100dvh-2rem)] w-full overflow-y-auto gap-0 rounded-[20px] p-0 sm:max-w-[760px]"
          data-testid="avatar-studio"
        >
          <DialogHeader className="border-b border-border px-7 py-5">
            <DialogTitle className="text-heading2 font-semibold">
              <Trans>Appearance</Trans>
            </DialogTitle>
            <DialogDescription className="sr-only">
              <Trans>Choose ears, nose, fur and color for your agent.</Trans>
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-6 p-7 sm:flex-row sm:gap-5">
            <div className="flex shrink-0 flex-col items-center text-center sm:w-36">
              <BotAvatar
                color={draftPhoto ?? draftColor}
                identity={identity}
                size={112}
                koalaAppearance={draftAppearance}
                activity="idle"
              />
              {name ? <div className="mt-3 text-body font-semibold">{name}</div> : null}
              <div className="mt-1 text-label text-muted-foreground">
                {[
                  labels.ears[draftAppearance.ears],
                  labels.noses[draftAppearance.nose].toLocaleLowerCase(),
                  labels.furs[draftAppearance.fur].toLocaleLowerCase(),
                  !draftPhoto && colorDef
                    ? labels.colors[colorDef.id]?.toLocaleLowerCase()
                    : undefined,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </div>
              {/* Koala fork: «A sorpresa» sits under the large koala. */}
              {draftPhoto ? null : (
                <div className="mt-3">
                  <KoalaSurpriseButton
                    roster={roster}
                    onPick={(look) => {
                      setDraftColor(look.color);
                      setDraftAppearance(look.koalaAppearance);
                    }}
                  />
                </div>
              )}
              {draftPhoto ? (
                <Button variant="ghost" size="sm" onClick={() => setDraftPhoto(null)}>
                  <Trans>Use Koala</Trans>
                </Button>
              ) : null}
              <Button
                variant="outline"
                size="sm"
                className={uploadButtonClass}
                onClick={() => setActiveTab(activeTab === "bot" ? "upload" : "bot")}
              >
                {activeTab === "bot" ? <Trans>Upload a photo</Trans> : <Trans>Koala</Trans>}
              </Button>
            </div>
            <Tabs
              value={activeTab}
              onValueChange={(next) => setActiveTab(next as "bot" | "upload")}
              className="min-w-0 flex-1"
            >
              <TabsContent value="bot" className="m-0" data-testid="avatar-studio-bot-tab">
                <BotLookPicker
                  value={draftColor}
                  photoSelected={Boolean(draftPhoto)}
                  identity={identity}
                  koalaAppearance={draftAppearance}
                  onChange={setDraftColor}
                  onAppearanceChange={setDraftAppearance}
                />
              </TabsContent>
              <TabsContent value="upload">
                <Button variant="ghost" size="sm" onClick={restoreDefaultAvatar}>
                  <Trans>Reset</Trans>
                </Button>
                <button
                  type="button"
                  aria-label={t`Image upload area`}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragOver(true);
                  }}
                  onDragLeave={() => setDragOver(false)}
                  onDrop={handleDrop}
                  onPaste={handlePaste}
                  onClick={() => fileInputRef.current?.click()}
                  className={`flex w-full flex-col items-center justify-center rounded-xl border border-dashed p-6 text-center transition-colors ${
                    dragOver
                      ? "border-primary bg-primary/10"
                      : "border-border bg-muted hover:border-foreground/30"
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) processImageFile(file);
                    }}
                  />
                  <div className="mb-2 grid size-10 place-items-center rounded-full bg-secondary text-muted-foreground">
                    <Upload size={18} strokeWidth={1.8} />
                  </div>
                  <p className="text-body-sm font-medium text-muted-foreground">
                    <Trans>Drag, drop, or paste an image</Trans>
                  </p>
                  <span className="mt-3 rounded-lg bg-secondary px-3 py-1.5 text-label font-medium text-foreground">
                    <Trans>Choose file</Trans>
                  </span>
                </button>
              </TabsContent>
            </Tabs>
          </div>

          {saveError ? (
            <p role="alert" className="px-7 text-destructive">
              <Trans>Could not save</Trans>
            </p>
          ) : null}
          <DialogFooter className="mx-0 mb-0 border-t border-border bg-background px-7 py-4 sm:justify-end">
            <Button
              variant="outline"
              type="button"
              disabled={saving}
              onClick={() => setOpen(false)}
            >
              <Trans>Cancel</Trans>
            </Button>
            <Button
              type="button"
              disabled={saving}
              onClick={() => void save()}
              className="bg-foreground text-background hover:bg-foreground/90"
            >
              <Trans>Save</Trans>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
