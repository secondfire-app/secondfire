/**
 * Koala, rispondere dal telefono (ritocco C, 22/11/2026): «Salva immagine». On a touch screen
 * a long press on a message's picture opens the message's commands, so the system's own «save
 * image» no longer shows. The picture is saved from the sheet instead.
 *
 * The way that holds on a phone is the system's own share sheet, which has «Salva immagine» and
 * puts the picture in the photos. Where the browser cannot share a file, the picture opens in a
 * tab of its own, where the system's long press saves it.
 */

export type SaveImageOutcome = "shared" | "cancelled" | "opened";

type Sharing = Pick<Navigator, "share" | "canShare">;

/** A file name the photos app accepts: the picture's own, with an extension from its type. */
export function imageFileName(name: string, mimeType: string): string {
  const base = name.trim() || "immagine";
  if (/\.[A-Za-z0-9]{2,5}$/.test(base)) return base;
  const extension = /^image\/([a-z0-9]+)/i.exec(mimeType)?.[1]?.toLowerCase();
  return `${base}.${extension === "jpeg" ? "jpg" : (extension ?? "png")}`;
}

/**
 * Saves the picture drawn at `src`. Called inside the tap itself: the share sheet opens only
 * for a touch, and the picture is already loaded, so reading it does not outlast the touch.
 */
export async function koalaSaveImage(
  src: string,
  name: string,
  mimeType: string,
  sharing: Partial<Sharing> = navigator,
  openTab: (url: string) => void = (url) => {
    window.open(url, "_blank", "noopener");
  },
): Promise<SaveImageOutcome> {
  if (typeof sharing.share === "function" && typeof sharing.canShare === "function") {
    try {
      const blob = await (await fetch(src)).blob();
      const type = blob.type || mimeType;
      const file = new File([blob], imageFileName(name, type), { type });
      if (sharing.canShare({ files: [file] })) {
        await sharing.share({ files: [file] });
        return "shared";
      }
    } catch (error) {
      // The person closed the share sheet: nothing else opens in its place.
      if (error instanceof DOMException && error.name === "AbortError") return "cancelled";
    }
  }
  openTab(src);
  return "opened";
}
