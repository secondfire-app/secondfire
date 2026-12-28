import { Trans } from "@lingui/react/macro";
import { Button } from "@secondfire/ui-web";
import { ScrollText } from "lucide-react";

export function SkillsMenuItem({ onClick }: { onClick?: () => void }) {
  if (!onClick) return null;
  return (
    <Button
      variant="ghost"
      size="lg"
      className="w-full justify-start gap-2.5 font-normal"
      onClick={onClick}
    >
      <ScrollText className="text-muted-foreground" strokeWidth={1.75} />
      <Trans>Skills</Trans>
    </Button>
  );
}
