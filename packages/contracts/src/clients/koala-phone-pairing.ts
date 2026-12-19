const PHONE_PAIRING_PROTOCOLS = new Set(["rakazo:", "secondfire:", "koalateam:"]);

/** Accepts the upstream technical scheme alongside Secondfire and Koala Team pairing links. */
export function isPhonePairingProtocol(protocol: string): boolean {
  return PHONE_PAIRING_PROTOCOLS.has(protocol.toLowerCase());
}
