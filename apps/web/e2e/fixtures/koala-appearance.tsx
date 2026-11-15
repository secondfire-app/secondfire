import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { KoalaAppearance } from "@rakazo/contracts";
import { koalaAppearanceForIndex } from "@rakazo/contracts";
import { LogoAvatar } from "@rakazo/ui-web";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { activateUiLocale } from "../../src/lib/i18n";
import { AvatarStudioPopover } from "../../src/pages/shell/avatar-studio-popover";
import "../../src/styles.css";

// Invented agent only. This fixture has no API connection and never loads a roster.
await activateUiLocale("it");
document.documentElement.dataset.theme =
  new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light";
function Fixture() {
  const [color, setColor] = useState("#2A92FE");
  const [pair, setPair] = useState<KoalaAppearance>({ ears: "punta", nose: "rombo" });
  return (
    <main className="min-h-screen bg-background p-10 text-foreground">
      <AvatarStudioPopover
        name="Legale"
        identity="invented-legal"
        value={color}
        koalaAppearance={pair}
        onChange={(next, _set, appearance) => {
          setColor(next);
          if (appearance) setPair(appearance);
        }}
      />
      <output data-testid="saved-appearance">{JSON.stringify({ color, ...pair })}</output>
      <div data-testid="koala-forty" className="mt-10 grid grid-cols-8 gap-5">
        {Array.from({ length: 40 }, (_, n) => (
          <div key={n} className="flex flex-col items-center gap-2">
            <LogoAvatar
              avatarValue="#2A92FE"
              koalaAppearance={koalaAppearanceForIndex(n)}
              size={38}
              motion={false}
            />
            <span className="text-label">{n + 1}</span>
          </div>
        ))}
      </div>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <I18nProvider i18n={i18n}>
    <Fixture />
  </I18nProvider>,
);
