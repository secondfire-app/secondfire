import { isSecondfirePilot } from "@secondfire/core";

export function SecondfireEmailTheme() {
  if (!isSecondfirePilot()) return null;
  return (
    <style>{`@media (prefers-color-scheme: dark) {
      .email-card { background-color: #18191C !important; }
    }`}</style>
  );
}

/** Both PNGs include the plate. The product name remains live text when images are blocked. */
export function SecondfireEmailMark() {
  if (!isSecondfirePilot()) return null;
  return (
    <>
      <picture>
        <source
          media="(prefers-color-scheme: dark)"
          srcSet="https://secondfire.app/secondfire/icon-dark-192.png"
        />
        <img
          src="https://secondfire.app/secondfire/icon-192.png"
          alt=""
          width="32"
          height="32"
          style={{ display: "inline-block", verticalAlign: "middle", marginInlineEnd: "4px" }}
        />
      </picture>
      &nbsp;
    </>
  );
}
