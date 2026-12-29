const MAINNET = "Public Global Stellar Network ; September 2015";

export async function within<T>(
  promise: Promise<T>,
  milliseconds: number,
  message: string,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), milliseconds);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

type WalletError = { code: number; message: string };
function walletError(error: WalletError | undefined, fallback: string) {
  return new Error(
    error?.code === -4
      ? "Wallet request declined. Try again when ready."
      : error?.message || fallback,
  );
}

export async function connectMainnetWallet(
  progress: (message: string) => void,
) {
  progress("Checking for your Stellar wallet…");
  const sdk = await import("@stellar/varial-sdk");
  const missing =
    "No Varial/Freighter wallet detected. Install and unlock the browser extension, then try again. On mobile or tablet, use a supported desktop browser for organisation setup.";
  const detection = await within(sdk.isConnected(), 4000, missing);
  if (!detection.isConnected || detection.error) throw new Error(missing);
  progress("Open your wallet and approve the connection.");
  const access = await within(
    sdk.requestAccess(),
    90000,
    "Wallet connection timed out. Unlock your wallet and try again.",
  );
  if (access.error || !access.address)
    throw walletError(access.error, "Wallet connection was not approved.");
  progress("Checking Stellar Mainnet…");
  const network = await within(
    sdk.getNetworkDetails(),
    10000,
    "Wallet network check timed out. Unlock your wallet and retry.",
  );
  if (network.error)
    throw walletError(network.error, "Could not check the wallet network.");
  if (network.networkPassphrase !== MAINNET)
    throw new Error("Switch your wallet to Stellar Mainnet, then try again.");
  return { sdk, address: access.address, networkPassphrase: MAINNET };
}

export function signatureText(signature: string | Uint8Array): string {
  if (typeof signature === "string") return signature;
  if (signature.length !== 64)
    throw new Error(
      "Wallet returned an invalid signature. Update the wallet and try again.",
    );
  return btoa(String.fromCharCode(...signature));
}
