import { useLingui } from "@lingui/react/macro";
import type { KoalaProjectStage } from "@rakazo/contracts";
import { cn } from "@rakazo/ui-web";
import { CircleCheck, CircleDashed, Contrast } from "lucide-react";
import type { KoalaDueWords } from "./koala-project-format";

/** Koala fork, progetti (21/11/2026): the three stages, with an icon and no colour (bozza 1). */
export const KOALA_PROJECT_STAGES: readonly KoalaProjectStage[] = ["todo", "in_progress", "done"];

export function useKoalaStageLabel() {
  const { t } = useLingui();
  return (stage: KoalaProjectStage) =>
    stage === "todo" ? t`To do` : stage === "in_progress" ? t`In progress` : t`Done`;
}

export function KoalaStageIcon({ stage, size = 14 }: { stage: KoalaProjectStage; size?: number }) {
  const Icon = stage === "todo" ? CircleDashed : stage === "in_progress" ? Contrast : CircleCheck;
  return <Icon size={size} strokeWidth={1.8} aria-hidden="true" />;
}

export function KoalaStagePill({ stage }: { stage: KoalaProjectStage }) {
  const label = useKoalaStageLabel();
  return (
    <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-muted px-1.5 py-0.5 font-semibold text-foreground text-label">
      <KoalaStageIcon stage={stage} />
      {label(stage)}
    </span>
  );
}

/** The three segments of the project page (bozza 3): the chosen one raised. */
export function KoalaStageSegments({
  stage,
  disabled,
  onChange,
}: {
  stage: KoalaProjectStage;
  disabled?: boolean;
  onChange: (stage: KoalaProjectStage) => void;
}) {
  const { t } = useLingui();
  const label = useKoalaStageLabel();
  return (
    <div
      role="radiogroup"
      aria-label={t`Status`}
      className="grid grid-cols-3 gap-1 rounded-2xl bg-muted p-1"
    >
      {KOALA_PROJECT_STAGES.map((item) => (
        // biome-ignore lint/a11y/useSemanticElements: a segmented control; each segment is a button.
        <button
          key={item}
          type="button"
          role="radio"
          aria-checked={item === stage}
          disabled={disabled}
          onClick={() => item !== stage && onChange(item)}
          className={cn(
            "flex min-h-11 items-center justify-center gap-1.5 rounded-xl font-semibold text-body-sm",
            item === stage ? "bg-background text-foreground shadow-sm" : "text-muted-foreground",
          )}
        >
          <KoalaStageIcon stage={item} size={16} />
          {label(item)}
        </button>
      ))}
    </div>
  );
}

export function useKoalaDueWords(): KoalaDueWords {
  const { t } = useLingui();
  return {
    dueToday: t`due today`,
    dueOn: (when) => t`due ${when}`,
    dueWas: (when) => t`was due ${when}`,
    doneOn: (when) => t`finished on ${when}`,
  };
}
