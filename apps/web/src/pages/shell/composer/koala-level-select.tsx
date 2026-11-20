import { useLingui } from "@lingui/react/macro";
import type { KoalaDataLevel } from "@rakazo/contracts";
import { KOALA_DATA_LEVELS, KOALA_DEFAULT_DATA_LEVEL } from "@rakazo/contracts";
import { OptionSelect } from "@rakazo/ui-web";
import { cn } from "@rakazo/ui-web/lib/utils";
import { Globe, Lock, LockKeyhole } from "lucide-react";

/**
 * Koala fork, livelli di riservatezza: the three levels a person chooses for a document they
 * upload. The menu starts from Privato, the level of anything nobody labelled.
 */
export function useKoalaLevelNames(): Record<KoalaDataLevel, string> {
  const { t } = useLingui();
  return {
    pubblico: t({ message: "Public", context: "koala data level" }),
    privato: t({ message: "Private", context: "koala data level" }),
    riservato: t({ message: "Confidential", context: "koala data level" }),
  };
}

export function KoalaLevelIcon({ level, size = 13 }: { level: KoalaDataLevel; size?: number }) {
  const Icon = level === "pubblico" ? Globe : level === "riservato" ? LockKeyhole : Lock;
  return <Icon size={size} strokeWidth={1.9} aria-hidden="true" />;
}

export function KoalaLevelSelect({
  value,
  onChange,
  fileName,
  disabled,
  className,
}: {
  value: KoalaDataLevel | undefined;
  onChange: (level: KoalaDataLevel) => void;
  /** Names the file in the menu's label, for screen readers. */
  fileName?: string;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useLingui();
  const names = useKoalaLevelNames();
  return (
    <OptionSelect
      size="sm"
      value={value ?? KOALA_DEFAULT_DATA_LEVEL}
      options={KOALA_DATA_LEVELS.map((level) => ({ value: level, label: names[level] }))}
      onValueChange={onChange}
      disabled={disabled}
      aria-label={fileName ? t`Confidentiality level of ${fileName}` : t`Confidentiality level`}
      data-testid="koala-level-select"
      className={cn("w-auto min-w-[6.5rem] text-caption", className)}
    />
  );
}
