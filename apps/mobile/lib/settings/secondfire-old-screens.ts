// compat-shim(after v0.40.0): links saved or sent before the rename open the screens' new names.
const OLD_SCREEN =
  /^((?:[a-z][a-z\d+.-]*:\/\/)?\/*(?:\([^)/]*\)\/)*)koala-(info|workspace|approvals|window-watch)(?=$|[/?#])/i;

/** The link with an old screen name replaced, keeping its scheme, parameters and anchor. */
export const renamedScreenLink = (link: string) => link.replace(OLD_SCREEN, "$1secondfire-$2");
