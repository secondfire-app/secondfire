import "../../src/styles.css";
import type { KoalaAppearance } from "@rakazo/contracts";
import { BOT_COLOR_LIST, KOALA_EARS, KOALA_FURS, KOALA_NOSES } from "@rakazo/contracts";
import { BotAvatar } from "@rakazo/ui-web";
import { createRoot } from "react-dom/client";

// Koala, second look: the definitive koala below 28 (koala-definitivo.txt, point 9), drawn by the
// product's own component at the sizes the screens use, for a capture. Invented agents.
const theme = new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light";
document.documentElement.dataset.theme = theme;
document.documentElement.classList.toggle("dark", theme === "dark");
document.body.style.background = "var(--koala-list)";
document.body.style.color = "var(--foreground)";

const sizes = [16, 20, 24, 28, 36];
const agents = ["Legale", "Vendite", "Acquisti", "Personale", "Marketing"].map((name, index) => ({
  id: `piccoli-${index}`,
  name,
  color: BOT_COLOR_LIST[(index * 2 + 1) % BOT_COLOR_LIST.length]!.hex,
  koalaAppearance: {
    ears: KOALA_EARS[index % KOALA_EARS.length]!,
    nose: KOALA_NOSES[index % KOALA_NOSES.length]!,
    fur: KOALA_FURS[index % KOALA_FURS.length]!,
  } as KoalaAppearance,
}));

createRoot(document.getElementById("root")!).render(
  <main style={{ padding: 24, fontFamily: "var(--font-sans)" }}>
    <table style={{ borderCollapse: "separate", borderSpacing: "18px 14px" }}>
      <thead>
        <tr>
          <th />
          {sizes.map((size) => (
            <th key={size} style={{ fontSize: 13, fontWeight: 500, color: "var(--koala-text-2)" }}>
              {size}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {agents.map((agent) => (
          <tr key={agent.id} data-agent={agent.name}>
            <td style={{ fontSize: 15, paddingInlineEnd: 8 }}>
              {agent.name}{" "}
              <small style={{ color: "var(--koala-text-2)" }}>({agent.koalaAppearance.fur})</small>
            </td>
            {sizes.map((size) => (
              <td key={size} style={{ textAlign: "center" }}>
                <BotAvatar
                  identity={agent.id}
                  color={agent.color}
                  koalaAppearance={agent.koalaAppearance}
                  size={size}
                />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </main>,
);
