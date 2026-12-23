// compat-shim(after v0.40.0): keep accepting legacy pairing schemes alongside secondfire://.
const PHONE_PAIRING_PROTOCOLS = new Set(["rakazo:", "secondfire:", "koalateam:", "koala-team:"]);

/** Accepts the upstream technical scheme alongside Secondfire and legacy pairing links. */
export function isPhonePairingProtocol(protocol: string): boolean {
  return PHONE_PAIRING_PROTOCOLS.has(protocol.toLowerCase());
}
