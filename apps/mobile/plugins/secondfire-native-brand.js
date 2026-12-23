const fs = require("node:fs");
const path = require("node:path");

const assets = path.resolve(__dirname, "../../../packages/secondfire-brand/assets/mobile");

// Metro collects static image imports even when the preset replaces the whole control.
exports.artwork = (request) => {
  if (request === "../../assets/app-mark.png" || request.startsWith("../../assets/app-icons/"))
    return path.join(assets, "app-mark.png");
  const example = request.match(/^\.\.\/\.\.\/assets\/onboarding\/([a-z-]+)\.png$/);
  if (!example) return request;
  const file = path.join(assets, "../site/examples", `${example[1]}.webp`);
  return fs.existsSync(file) ? file : request;
};

// Limit changes to copied display strings. Keep Swift symbols, plist keys and URL schemes.
function label(file) {
  const source = fs.readFileSync(file, "utf8");
  const changed = source.replace(/"[^"\n]*\bRakazo\b[^"\n]*"|<string>Rakazo<\/string>/g, (text) =>
    text.replace(/\bRakazo\b/g, "Secondfire"),
  );
  if (source !== changed) fs.writeFileSync(file, changed);
}

exports.widget = (widget, app, files) => {
  const set = path.join(widget, "Assets.xcassets/AppMark.imageset");
  const images = ["app-mark.png", "app-mark-dark.png"].map((filename, index) => {
    fs.copyFileSync(path.join(assets, filename), path.join(set, filename));
    const appearances = index ? [{ appearance: "luminosity", value: "dark" }] : undefined;
    return { filename, idiom: "universal", appearances };
  });
  fs.writeFileSync(
    path.join(set, "Contents.json"),
    JSON.stringify({ images, info: { author: "xcode", version: 1 } }),
  );
  label(path.join(widget, "Info.plist"));
  label(path.join(widget, "HomeBots.swift"));
  label(path.join(widget, "PageWidget.swift"));
  for (const file of files) label(path.join(app, file));
};

exports.watchAssets = (original) =>
  (process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) === "1"
    ? assets
    : original;

exports.complications = (directory) => {
  if ((process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) !== "1")
    return;
  label(path.join(directory, "Info.plist"));
  label(path.join(directory, "RakazoComplications.swift"));
};

exports.watch = (directory) => {
  if ((process.env.EXPO_PUBLIC_SECONDFIRE_PILOT || process.env.EXPO_PUBLIC_KOALA_PILOT) !== "1")
    return;
  fs.copyFileSync(
    path.join(assets, "icon.png"),
    path.join(directory, "WatchAssets.xcassets/AppIcon.appiconset/app-icon.png"),
  );
  label(path.join(directory, "RakazoWatch.swift"));
  label(path.join(directory, "WatchCallScreen.swift"));
};
