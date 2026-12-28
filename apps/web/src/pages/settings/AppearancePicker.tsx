import { useLingui } from "@lingui/react/macro";
// SECONDFIRE: brand
import { SecondfirePreferencesContext } from "@secondfire/secondfire-brand/preferences";
import { ToggleGroup, ToggleGroupItem, toast } from "@secondfire/ui-web";
import { lazy, Suspense, useContext } from "react";
import { uiAppearancePreference } from "../../lib/preferences/ui-appearance";
import type { AppearanceItem } from "./AppearanceAgentPilot";

const AppearanceAgentPilot = lazy(() => import("./AppearanceAgentPilot"));

export function AppearancePicker() {
  const { t } = useLingui();
  // SECONDFIRE: brand
  const local = uiAppearancePreference.use();
  const preferences = useContext(SecondfirePreferencesContext);
  const value = preferences?.data?.theme ?? local;
  function setTheme(theme: AppearanceItem["value"]) {
    if (!preferences) {
      uiAppearancePreference.set(theme);
      return;
    }
    void preferences.save({ theme }).catch(() => toast.error(t`Could not save appearance`));
  }
  const label = t`Appearance`;
  const items: AppearanceItem[] = [
    { value: "system", label: t`System` },
    { value: "light", label: t`Light` },
    { value: "dark", label: t`Dark` },
  ];

  const picker = (
    <ToggleGroup
      aria-label={label}
      data-testid="ui-appearance-select"
      value={[value]}
      onValueChange={([next]) => {
        const item = items.find((item) => item.value === next);
        // SECONDFIRE: brand
        if (item) setTheme(item.value);
      }}
      spacing={1}
      variant="segmented"
      className="grid min-w-0 grid-cols-3"
    >
      {items.map((item) => (
        <ToggleGroupItem
          key={item.value}
          value={item.value}
          data-testid={`ui-appearance-${item.value}`}
        >
          {item.label}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );

  if (new URLSearchParams(window.location.search).get("ui-sdk-pilot") !== "1") return picker;

  return (
    <Suspense fallback={picker}>
      {/* SECONDFIRE: brand */}
      <AppearanceAgentPilot label={label} value={value} items={items} onValueChange={setTheme}>
        {picker}
      </AppearanceAgentPilot>
    </Suspense>
  );
}
