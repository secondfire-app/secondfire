import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import type { KoalaAppearance } from "@rakazo/contracts";
import { KOALA_EARS, KOALA_FURS, KOALA_NOSES } from "@rakazo/contracts";
import { KOALA_STATES } from "@rakazo/core";
import { LogoAvatar } from "@rakazo/ui-web";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { activateUiLocale } from "../../src/lib/locale/i18n";
import { AvatarStudioPopover } from "../../src/pages/shell/bots/avatar-studio-popover";
import "../../src/styles.css";

// Invented agent only. This fixture has no API connection and never loads a roster.
await activateUiLocale("it");
document.documentElement.dataset.theme =
  new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light";
function Fixture() {
  const [color, setColor] = useState("#2A92FE");
  const [pair, setPair] = useState<KoalaAppearance>({
    ears: "piegate",
    nose: "largo",
    fur: "chiaro",
  });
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
      {[48, 20].map((size) => (
        <div
          key={size}
          data-testid={`koala-forty-${size}`}
          className="mt-10 grid w-fit grid-cols-10 gap-3"
        >
          {KOALA_FURS.flatMap((fur) =>
            KOALA_EARS.flatMap((ears) =>
              KOALA_NOSES.map((nose) => (
                <LogoAvatar
                  key={`${fur}${ears}${nose}`}
                  avatarValue="#2A92FE"
                  koalaAppearance={{ ears, nose, fur }}
                  size={size}
                  motion={false}
                />
              )),
            ),
          )}
        </div>
      ))}
      <div data-testid="koala-sizes" className="mt-10 flex flex-wrap items-end gap-4">
        {[20, 28, 36, 44, 48, 64, 112, 128, 148].map((size) => (
          <div key={size} className="flex flex-col items-center gap-2">
            <LogoAvatar
              avatarValue="#2A92FE"
              koalaAppearance={{ ears: "classiche", nose: "classico", fur: "chiaro" }}
              size={size}
              motion={false}
            />
            <span className="text-label">{size}</span>
          </div>
        ))}
      </div>
      <div data-testid="koala-states" className="mt-10 flex flex-wrap gap-6">
        {KOALA_STATES.map((state) => (
          <div key={state} className="flex flex-col items-center gap-2">
            <LogoAvatar
              avatarValue="#FF5EB1"
              koalaAppearance={{ ears: "classiche", nose: "classico", fur: "chiaro" }}
              size={112}
              state={state}
              label={state}
            />
            <span className="text-label">{state}</span>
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
