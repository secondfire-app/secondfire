import { flameNotification, flames, flameValue } from "@rakazo/core";

// The demo identifies its examples by color. Landing illustrations use job names.
const examples: Record<string, number> = {
  "chief-of-staff": 0,
  "#3EC5A8": 0,
  "expense-manager": 1,
  "#F2622A": 1,
  "account-manager": 2,
  "#9B5CF6": 2,
  "inbox-manager": 6,
  "#6A6BF5": 6,
  "sales-outbound": 8,
  "#F5A03C": 8,
  "talent-scout": 9,
  "#3B82F6": 9,
  "coding-agent": 10,
  "#3BAA45": 10,
  "paid-media": 7,
  "#D9508A": 11,
};

export function demoFlame(key: string) {
  const shape = examples[key] ?? 0;
  return flameNotification({ id: key, color: flameValue(shape, flames[shape]!.hex) });
}
