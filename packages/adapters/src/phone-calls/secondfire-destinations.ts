import { callableNumber } from "@secondfire/core";
import { parsePhoneNumberFromString } from "libphonenumber-js/max";

export function destinationCountries() {
  const value = process.env.TELEPHONY_ALLOWED_COUNTRIES?.trim();
  if (!value) return;
  const codes = value
    .toUpperCase()
    .split(",")
    .map((code) => code.trim());
  return codes.every((code) => ["IT", "US", "CA"].includes(code)) ? [...new Set(codes)] : [];
}

export function phoneDestination(input: string) {
  const countries = destinationCountries();
  if (!countries) return callableNumber(input);
  const refused = {
    error: countries.includes("IT")
      ? "Use international format, including +39 for Italy and the initial zero of a landline."
      : "Use an ordinary phone number in a country enabled for calls.",
  };
  if (!countries.length)
    return { error: "The operator must correct the allowed calling countries." };
  const raw = input.trim();
  if (!/^\+?[0-9][0-9 ().-]*$/.test(raw)) return refused;
  const compact = raw.replace(/[ ().-]/g, "");
  // A local Italian mobile can also look like a North American number.
  if (countries.includes("IT") && !compact.startsWith("+")) return refused;
  if (compact.startsWith("+39")) {
    // Only geographic and ordinary mobile ranges. Exclude short, service, satellite,
    // shared-cost and premium destinations independently of provider metadata.
    if (
      compact.startsWith("+390549") ||
      compact.startsWith("+390878") ||
      !countries.includes("IT") ||
      !/^\+39(?:0[1-9]\d{4,9}|3[1-9]\d{7,8})$/.test(compact)
    )
      return refused;
    return ordinaryItalianNumber(compact) ? { number: compact } : refused;
  }
  const domestic = callableNumber(raw);
  if ("error" in domestic) return refused;
  const phone = parsePhoneNumberFromString(domestic.number, { extract: false });
  if (countries.includes("US") && phone?.isValid() && phone.getType() === "TOLL_FREE")
    return domestic;
  if (!phone?.country || !countries.includes(phone.country) || !phone.isValid()) return refused;
  return ["FIXED_LINE", "MOBILE", "FIXED_LINE_OR_MOBILE"].includes(phone.getType() ?? "")
    ? domestic
    : refused;
}

export function destinationLabel(number: string, fallback: string) {
  return number.startsWith("+39")
    ? (parsePhoneNumberFromString(number)?.formatInternational() ?? fallback)
    : fallback;
}

export function ordinaryItalianNumber(compact: string) {
  const phone = parsePhoneNumberFromString(compact, { extract: false });
  if (phone?.country !== "IT" || phone.number !== compact || !phone.isValid()) return false;
  const expected = compact.startsWith("+390") ? "FIXED_LINE" : "MOBILE";
  return phone.getType() === expected;
}
