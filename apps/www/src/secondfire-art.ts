import { flameNotification, flames, flameValue } from "@secondfire/core";

// The demo identifies its examples by color. Landing illustrations use job names.
const examples = [
  { role: "chief-of-staff", color: "#3EC5A8", shape: 0 },
  { role: "expense-manager", color: "#F2622A", shape: 1 },
  { role: "account-manager", color: "#9B5CF6", shape: 2 },
  { role: "inbox-manager", color: "#6A6BF5", shape: 6 },
  { role: "sales-outbound", color: "#F5A03C", shape: 8 },
  { role: "talent-scout", color: "#3B82F6", shape: 9 },
  { role: "coding-agent", color: "#3BAA45", shape: 10 },
  { role: "paid-media", color: "#D9508A", shape: 7 },
];

export function demoFlame(key: string) {
  const shape = examples.find(({ role, color }) => role === key || color === key)?.shape ?? 0;
  return flameNotification({
    id: key,
    color: flameValue(flames.length + shape, flames[shape]!.hex),
  });
}
