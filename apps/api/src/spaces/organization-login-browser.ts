import { configuredProtectedBrowser, EncryptedSecretStore } from "@secondfire/adapters";

export async function organizationLoginBrowser(encryptionKey: string) {
  const launch = await configuredProtectedBrowser();
  if (launch) return { launch, encryption: new EncryptedSecretStore(encryptionKey) };
}
