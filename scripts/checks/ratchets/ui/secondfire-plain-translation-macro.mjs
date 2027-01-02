export const message =
  "Translate with a plain `t` from useLingui or @lingui/core/macro: the macro does not see `x.t`, so the built app shows an empty text. In a stable callback use `t` and list it in the dependencies.";

export const include = ["apps/{web,mobile,desktop}/**/*.{ts,tsx}", "packages/*/src/**/*.{ts,tsx}"];

export const pattern = /[\w\])]\??\.t`/g;
