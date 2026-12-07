import { readFileSync } from "node:fs";

const { build } = JSON.parse(
  readFileSync(new URL("../desktop/package.json", import.meta.url), "utf8"),
);
const mark = "../../packages/koala-brand/assets/mobile/icon.png";

export default {
  ...build,
  appId: "com.koalamanager.team.desktop",
  productName: "Koala Team",
  extraMetadata: { ...build.extraMetadata, productName: "Koala Team" },
  publish: null,
  mac: { ...build.mac, icon: mark, notarize: false },
  win: { ...build.win, icon: "../../packages/koala-brand/assets/koala-icon.ico" },
  linux: { ...build.linux, icon: mark },
};
