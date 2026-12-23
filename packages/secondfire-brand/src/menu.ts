export type MenuStatus = { hasNews: boolean; pendingDeliveries: boolean };
type Link = { id: string; label: string };

export const sharedNotesLabel = "Note condivise";
export const accessLabel = "Accessi aziendali";
export const deliveriesLabel = "Documenti e invii";

export function hasPixelMenu(links: readonly Link[]) {
  return links.some(({ id }) => id === "guida" || id === "koala-news" || id === "koala-projects");
}

export function pixelMenu<T extends Link>(links: readonly T[], status?: MenuStatus) {
  const work: T[] = [];
  const help: T[] = [];
  const other: T[] = [];
  for (const link of links) {
    switch (link.id) {
      case "koala-projects":
      case "koala-chats":
      case "koala-teams":
      case "koala-memoria":
        work.push(link);
        break;
      case "guida":
        help.push(link);
        break;
      case "koala-news":
        if (status?.hasNews) help.push(link);
        break;
      case "koala-permissions":
        if (status?.pendingDeliveries) work.push({ ...link, label: "Invii in attesa" });
        break;
      case "koala-aspetto":
      case "koala-models":
      case "koala-officina":
        break;
      default:
        other.push(link);
    }
  }
  return { work, help, other };
}
