import { Trans, useLingui } from "@lingui/react/macro";
import { Button, Dialog, DialogContent, DialogTitle } from "@rakazo/ui-web";
import { ArrowLeft, Download, FileText, Folder, Upload, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RpcClient } from "../lib/query/rpc";
import { useSpaceRpc } from "../lib/query/space-rpc";

type Entry = Awaited<ReturnType<RpcClient["computer"]["files"]>>[number];
type Props = { botId: string; shared: boolean; running: boolean; hasControl: boolean };
/** Solo installations keep the existing computer screen; shared spaces get the filtered file view. */
export function KoalaUseFilesControl(props: Props) {
  const [open, setOpen] = useState(false);
  if (!props.shared) return null;
  return (
    <>
      <Button variant="outline" size="sm" className="min-h-11" onClick={() => setOpen(true)}>
        <Folder size={16} aria-hidden />
        <Trans>Files</Trans>
      </Button>
      {open && <KoalaUseFilesBrowser {...props} onClose={() => setOpen(false)} />}
    </>
  );
}
export function KoalaUseFilesBrowser({
  botId,
  running,
  hasControl,
  onClose,
}: Props & { onClose: () => void }) {
  const { t } = useLingui();
  const rpc = useSpaceRpc();
  const [folders, setFolders] = useState<Array<{ path: string; title: string }>>([]);
  const current = folders.at(-1);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [preview, setPreview] = useState<{ name: string; content: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const epoch = useRef(0);
  const upload = useRef<HTMLInputElement>(null);
  const refresh = useCallback(async () => {
    const request = ++epoch.current;
    setPreview(null);
    setError("");
    setBusy(true);
    setEntries([]);
    try {
      const files = await rpc.computer.files({ botId, path: current?.path ?? "/" });
      if (request === epoch.current) setEntries(files);
    } catch {
      if (request === epoch.current) setError(t`File not found`);
    } finally {
      if (request === epoch.current) setBusy(false);
    }
  }, [rpc, botId, current?.path, t]);
  useEffect(() => {
    void refresh();
    const changed = () => {
      void refresh();
    };
    window.addEventListener("koala-access:changed", changed);
    window.addEventListener("koala-chats:revoked", changed);
    return () => {
      ++epoch.current;
      window.removeEventListener("koala-access:changed", changed);
      window.removeEventListener("koala-chats:revoked", changed);
    };
  }, [refresh]);
  async function open(entry: Entry) {
    if (entry.kind === "dir") {
      setFolders([
        ...folders,
        { path: entry.path, title: entry.name ?? entry.path.split("/").at(-1) ?? "" },
      ]);
      return;
    }
    const request = ++epoch.current;
    setError("");
    setPreview(null);
    setBusy(true);
    try {
      const file = await rpc.computer.readFile({ botId, path: entry.path });
      if (request === epoch.current)
        setPreview({
          name: entry.name ?? entry.path.split("/").at(-1) ?? "",
          content: file.content,
        });
    } catch {
      if (request === epoch.current) setError(t`File not found or cannot be previewed`);
    } finally {
      if (request === epoch.current) setBusy(false);
    }
  }
  async function download(entry: Entry) {
    setError("");
    try {
      const file = await rpc.computer.downloadFile({ botId, path: entry.path });
      const bytes = Uint8Array.from(atob(file.contentBase64), (char) => char.charCodeAt(0));
      const url = URL.createObjectURL(new Blob([bytes]));
      const link = document.createElement("a");
      link.href = url;
      link.download = entry.name ?? entry.path.split("/").at(-1) ?? "file";
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError(t`File not found`);
    }
  }
  async function uploadFile(file: File) {
    setBusy(true);
    setError("");
    try {
      const contentBase64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      await rpc.computer.uploadFile({
        botId,
        path: [current?.path, file.name].filter(Boolean).join("/"),
        contentBase64,
      });
      await refresh();
    } catch {
      setError(t`Could not upload this file`);
    } finally {
      setBusy(false);
      if (upload.current) upload.current.value = "";
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        overlayForceRender
        className="flex h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-4xl flex-col gap-0 rounded-xl bg-background p-3 sm:h-[calc(100dvh-4rem)] sm:p-5"
      >
        <div className="flex min-h-11 items-center gap-2 border-b pb-2">
          {folders.length > 0 && (
            <Button
              variant="ghost"
              size="icon"
              className="min-h-11 min-w-11"
              aria-label={t`Back`}
              onClick={() => setFolders(folders.slice(0, -1))}
            >
              <ArrowLeft size={18} />
            </Button>
          )}
          <DialogTitle className="min-w-0 flex-1 truncate text-body-lg font-medium">
            {current?.title ?? t`Files`}
          </DialogTitle>
          {hasControl && running && (
            <>
              <input
                ref={upload}
                type="file"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void uploadFile(file);
                }}
              />
              <Button
                variant="outline"
                size="sm"
                className="min-h-11"
                disabled={busy}
                onClick={() => upload.current?.click()}
              >
                <Upload size={16} aria-hidden />
                <Trans>Upload</Trans>
              </Button>
            </>
          )}
          <Button
            variant="ghost"
            size="icon"
            className="min-h-11 min-w-11"
            aria-label={t`Close files`}
            onClick={onClose}
          >
            <X size={18} />
          </Button>
        </div>
        {error && (
          <p role="alert" className="py-3 text-body-sm text-destructive">
            {error}
          </p>
        )}
        <div className="min-h-0 flex-1 overflow-auto py-2">
          {busy ? (
            <p className="py-3 text-muted-foreground">
              <Trans>Loading…</Trans>
            </p>
          ) : preview ? (
            <>
              <Button variant="ghost" className="min-h-11" onClick={() => setPreview(null)}>
                <ArrowLeft size={16} />
                <Trans>Back to files</Trans>
              </Button>
              <h3 className="py-2 font-medium">{preview.name}</h3>
              <pre className="whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-body-sm">
                {preview.content}
              </pre>
            </>
          ) : entries.length ? (
            entries.map((entry) => (
              <div
                key={entry.path}
                className="flex min-h-11 items-center border-b border-border/50"
              >
                <button
                  type="button"
                  className="flex min-h-11 min-w-0 flex-1 items-center gap-3 px-2 text-left hover:bg-muted"
                  onClick={() => void open(entry)}
                >
                  {entry.kind === "dir" ? (
                    <Folder size={18} className="shrink-0" aria-hidden />
                  ) : (
                    <FileText size={18} className="shrink-0" aria-hidden />
                  )}
                  <span className="truncate">{entry.name ?? entry.path.split("/").at(-1)}</span>
                  {entry.chatTitle && (
                    <span className="ml-auto text-body-xs text-muted-foreground">
                      <Trans>Chat</Trans>
                    </span>
                  )}
                </button>
                {entry.kind === "file" && running && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="min-h-11 min-w-11"
                    aria-label={t`Download`}
                    onClick={() => void download(entry)}
                  >
                    <Download size={16} />
                  </Button>
                )}
              </div>
            ))
          ) : (
            <p className="py-3 text-body-sm text-muted-foreground">
              <Trans>No files here</Trans>
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
