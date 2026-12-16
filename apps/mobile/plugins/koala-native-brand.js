const fs = require("node:fs");
const path = require("node:path");

const assets = path.resolve(__dirname, "../../../packages/koala-brand/assets/mobile");

// Limit changes to copied display strings. Keep Swift symbols, plist keys and URL schemes.
function label(file) {
  const source = fs.readFileSync(file, "utf8");
  const changed = source.replace(/"[^"\n]*\bRakazo\b[^"\n]*"|<string>Rakazo<\/string>/g, (text) =>
    text.replace(/\bRakazo\b/g, "Secondfire"),
  );
  if (source !== changed) fs.writeFileSync(file, changed);
}

exports.widget = (widget, app, files) => {
  fs.copyFileSync(
    path.join(assets, "app-mark.png"),
    path.join(widget, "Assets.xcassets/AppMark.imageset/app-mark.png"),
  );
  label(path.join(widget, "Info.plist"));
  label(path.join(widget, "HomeBots.swift"));
  for (const file of files) label(path.join(app, file));
};

exports.complications = (directory) => {
  if (process.env.EXPO_PUBLIC_KOALA_PILOT !== "1") return;
  label(path.join(directory, "Info.plist"));
  label(path.join(directory, "RakazoComplications.swift"));
};

exports.watch = (directory) => {
  if (process.env.EXPO_PUBLIC_KOALA_PILOT !== "1") return;
  fs.copyFileSync(
    path.join(assets, "icon.png"),
    path.join(directory, "WatchAssets.xcassets/AppIcon.appiconset/app-icon.png"),
  );
  label(path.join(directory, "RakazoWatch.swift"));
};
