import type { NavLink } from "@secondfire/contracts";
import type { MenuStatus } from "@secondfire/secondfire-brand/menu";
import { hasPixelMenu, pixelMenu } from "@secondfire/secondfire-brand/menu";
import { requestFor } from "@secondfire/secondfire-guide/page-data";
import { Button } from "@secondfire/ui-web";
import { useQuery } from "@tanstack/react-query";
import {
  BookMarked,
  Brain,
  FileClock,
  FolderKanban,
  MessagesSquare,
  Newspaper,
  Users,
} from "lucide-react";
import type { ComponentProps } from "react";
import { useEffect } from "react";
import { useQueryUserId } from "../../../lib/query/query";
import { watchWorkspace } from "../../secondfire-watch";

export function useMenuStatus(open: boolean, space: string | undefined) {
  const user = useQueryUserId();
  const enabled = open && Boolean(space);
  const { data, refetch } = useQuery({
    queryKey: ["secondfire-menu", user, space],
    queryFn: ({ signal }) => requestFor(space!)<MenuStatus>("menu", "GET", undefined, signal),
    enabled,
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: "always",
  });
  useEffect(() => {
    if (enabled && space) return watchWorkspace(space, () => void refetch());
  }, [enabled, space, refetch]);
  return data;
}

/** One drawing for each of our pages, wherever a menu lists them. */
export const menuIcons = {
  "koala-projects": FolderKanban,
  "koala-chats": MessagesSquare,
  "koala-teams": Users,
  "koala-memoria": Brain,
  "koala-permissions": FileClock,
  guida: BookMarked,
  "koala-news": Newspaper,
};

function OmitResource(_props: ComponentProps<"a">) {
  return null;
}

export function footerMenu(
  links: NavLink[],
  status: MenuStatus | undefined,
  onLink?: (link: NavLink) => void,
) {
  if (!hasPixelMenu(links)) return { other: links, ResourceLink: "a" as const };
  const { work, help, other } = pixelMenu(links, status);
  return {
    work: renderLinks(work, onLink),
    help: renderLinks(help, onLink),
    other,
    ResourceLink: OmitResource,
  };
}

function renderLinks(links: NavLink[], onLink?: (link: NavLink) => void) {
  return links.map((link) => {
    const Icon = menuIcons[link.id as keyof typeof menuIcons];
    return (
      <Button
        key={link.id}
        variant="ghost"
        size="lg"
        className="w-full justify-start gap-2.5 font-normal"
        onClick={() => onLink?.(link)}
      >
        <Icon className="text-muted-foreground" strokeWidth={1.75} />
        {link.label}
      </Button>
    );
  });
}
