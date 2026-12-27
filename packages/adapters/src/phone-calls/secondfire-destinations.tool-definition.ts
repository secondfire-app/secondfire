import { destinationCountries } from "./secondfire-destinations.js";

export function destinationInstruction() {
  const countries = destinationCountries();
  if (!countries) return "Only US and Canadian numbers.";
  return countries.length
    ? `Only call ordinary numbers in ${countries.join(", ")}. Use international format, keeping the initial zero of Italian landlines.`
    : "Outbound calls are disabled.";
}
