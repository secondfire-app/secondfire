export const message =
  "Do not define local record-guard helpers (isRecord, asRecord, isObject, isPlainObject). Import isRecord, asRecord, or isPlainObject from @secondfire/core.";

export const include = ["{packages,apps}/**/*.{ts,tsx,mts,cts,js,mjs,cjs}"];

export const exclude = [
  "packages/core/src/primitives/records.ts",
  // @secondfire/logging is a leaf package without a dependency on @secondfire/core.
  "packages/logging/**",
  // Runs under plain Node via scripts/check-email-copy.ts with no runtime imports.
  "packages/auth/src/email-copy/validate.ts",
  // Expo loads app.config.ts under plain Node where @secondfire/core's barrel cannot resolve.
  "apps/mobile/app.config.ts",
];

export const pattern =
  /\b(?:function\s+(?:isRecord|asRecord|isObject|isPlainObject)|const\s+(?:isRecord|asRecord|isObject|isPlainObject)\s*=)\b/g;
