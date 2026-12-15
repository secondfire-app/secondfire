import type { NavLink } from "@rakazo/contracts";
import type { MenuStatus } from "@rakazo/koala-brand/menu";
import { requestFor } from "@rakazo/koala-pilot-guide/page-data";
import { Button } from "@rakazo/ui-web";
import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  Brain,
  FileClock,
  FolderKanban,
  MessagesSquare,
  Newspaper,
  Users,
} from "lucide-react";
import { useEffect } from "react";
import { useQueryUserId } from "../../../lib/query/query";
import { watchWorkspace } from "../../koala-watch";

export function useMenuStatus(open: boolean, space: string | undefined) {
  const user = useQueryUserId();
  const enabled = open && Boolean(space);
  const { data, refetch } = useQuery({
    queryKey: ["koala-menu", user, space],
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

const icons = {
  "koala-projects": FolderKanban,
  "koala-chats": MessagesSquare,
  "koala-teams": Users,
  "koala-memoria": Brain,
  "koala-permissions": FileClock,
  guida: BookOpen,
  "koala-news": Newspaper,
};

export function PixelLinks({
  links,
  onLink,
}: {
  links: NavLink[];
  onLink?: (link: NavLink) => void;
}) {
  return links.map((link) => {
    const Icon = icons[link.id as keyof typeof icons];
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
