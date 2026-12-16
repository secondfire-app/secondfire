import type { CSSProperties } from "react";
import { Link, Text } from "react-email";
import { linkStyle, withNodes } from "./email.js";
import type { SayCopy } from "./email-copy/deployment-copy.js";

export function WelcomeRepositoryStep({
  copy,
  stepStyle,
}: {
  copy: SayCopy<"welcome">;
  stepStyle: CSSProperties;
}) {
  if (process.env.KOALA_PILOT === "1") return null;
  return (
    <>
      <Text style={stepStyle}>
        <strong>3. {copy("starTitle")}</strong>
      </Text>
      <Text style={{ marginTop: 0 }}>
        {withNodes(copy("star"), {
          star: (
            <Link href="https://github.com/elie222/rakazo" style={linkStyle}>
              {copy("starLink")}
            </Link>
          ),
        })}
      </Text>
    </>
  );
}
