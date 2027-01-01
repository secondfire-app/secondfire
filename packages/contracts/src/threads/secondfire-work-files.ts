export const WORK_FILE_EXTENSIONS = {
  "application/xml": ".xml",
  "text/tab-separated-values": ".tsv",
  "application/yaml": ".yaml",
  "application/vnd.oasis.opendocument.text": ".odt",
  "application/vnd.oasis.opendocument.spreadsheet": ".ods",
  "application/vnd.oasis.opendocument.presentation": ".odp",
  "application/rtf": ".rtf",
  "application/pkcs7-mime": ".p7m",
  "text/calendar": ".ics",
  "text/vcard": ".vcf",
} as const;

type WorkFileType = keyof typeof WORK_FILE_EXTENSIONS;
export const WORK_FILE_TYPES = Object.keys(WORK_FILE_EXTENSIONS) as WorkFileType[];

export function isWorkFileType(type: string): type is WorkFileType {
  return Object.hasOwn(WORK_FILE_EXTENSIONS, type);
}

const byExtension = new Map<string, WorkFileType>(
  WORK_FILE_TYPES.map((type) => [WORK_FILE_EXTENSIONS[type], type]),
);
byExtension.set(".yml", "application/yaml");
export const WORK_FILE_SUFFIXES = [...byExtension.keys()];

const aliases = new Map<string, WorkFileType>([
  ["application/x-xml", "application/xml"],
  ["text/xml", "application/xml"],
  ["text/yaml", "application/yaml"],
  ["application/x-yaml", "application/yaml"],
  ["text/x-yaml", "application/yaml"],
  ["text/rtf", "application/rtf"],
  ["application/x-pkcs7-mime", "application/pkcs7-mime"],
  ["text/x-vcard", "text/vcard"],
]);

export function workFileTypeForName(name: string) {
  const dot = name.lastIndexOf(".");
  return dot < 0 ? undefined : byExtension.get(name.slice(dot).toLowerCase());
}

/** Leave unrelated formats to the existing resolver. A specific work type must match the suffix. */
export function inferWorkFileType(
  name: string,
  reported?: string,
): WorkFileType | null | undefined {
  const named = workFileTypeForName(name);
  const base = reported?.split(";", 1)[0]?.trim().toLowerCase() ?? "";
  const type = isWorkFileType(base) ? base : aliases.get(base);
  if (type) return !name.includes(".") || named === type ? type : null;
  if (!named) return undefined;
  // Plain text now covers YAML too. Preserve explicit YAML types and binary picker fallbacks.
  if (named === "application/yaml" && (!base || base === "text/plain")) return undefined;
  if (!base || base === "application/octet-stream" || base === "text/plain") return named;
  return undefined;
}
