import "../../src/styles.css";
import type { KoalaFur } from "@rakazo/contracts";
import { BOT_COLOR_LIST, KOALA_EARS, KOALA_NOSES } from "@rakazo/contracts";
import { BotAvatar } from "@rakazo/ui-web";
import { createRoot } from "react-dom/client";

// Koala fork, the colored koala (Leonardo, 19/11/2026): every palette color on light and medium
// fur, drawn by the product's own component on the app's backgrounds, for a capture. Invented.
const theme = new URLSearchParams(location.search).get("theme") === "dark" ? "dark" : "light";
document.documentElement.dataset.theme = theme;
document.documentElement.classList.toggle("dark", theme === "dark");
document.body.style.background = "var(--background)";
document.body.style.color = "var(--foreground)";

const backgrounds =
  theme === "dark"
    ? [
        ["Scuro", "#0E0E0E"],
        ["Scuro, riga scelta", "#242424"],
      ]
    : [
        ["Bianco", "#FFFFFF"],
        ["Grigio del menu", "#F5F5F5"],
        ["Riga scelta", "#E4E4E4"],
      ];

function Table({ sizes, furs, testId }: { sizes: number[]; furs: KoalaFur[]; testId: string }) {
  return (
    <div data-testid={testId} style={{ display: "flex", gap: 0 }}>
      {backgrounds.map(([name, background]) => (
        <table
          key={name}
          style={{ background, borderCollapse: "separate", borderSpacing: "10px 6px" }}
        >
          <thead>
            <tr>
              <th colSpan={sizes.length * furs.length} style={{ fontSize: 12, fontWeight: 600 }}>
                {name}
              </th>
            </tr>
            <tr>
              {furs.flatMap((fur) =>
                sizes.map((size) => (
                  <th
                    key={`${fur}-${size}`}
                    style={{ fontSize: 11, fontWeight: 400, opacity: 0.6 }}
                  >
                    {size}
                    {fur === "medio" ? " m" : ""}
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {BOT_COLOR_LIST.map((option, index) => (
              <tr key={option.id} data-color={option.hex}>
                {furs.flatMap((fur) =>
                  sizes.map((size) => (
                    <td
                      key={`${fur}-${size}`}
                      style={{ textAlign: "center", verticalAlign: "middle" }}
                    >
                      <BotAvatar
                        identity={`colorato-${option.id}`}
                        color={option.hex}
                        koalaAppearance={{
                          ears: KOALA_EARS[index % KOALA_EARS.length]!,
                          nose: KOALA_NOSES[index % KOALA_NOSES.length]!,
                          fur,
                        }}
                        size={size}
                      />
                    </td>
                  )),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      ))}
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <main style={{ padding: 16, fontFamily: "var(--font-sans)", display: "grid", gap: 24 }}>
    <Table testId="koala-colorato-tavola" sizes={[20, 24, 32, 40, 56]} furs={["chiaro"]} />
    <Table testId="koala-colorato-medio" sizes={[20, 32, 56]} furs={["chiaro", "medio"]} />
    <Table testId="koala-colorato-piccoli" sizes={[20, 24]} furs={["chiaro", "medio"]} />
  </main>,
);
