import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { Asset, Keypair, Networks, StrKey, rpc } from "@stellar/stellar-sdk";
import type { Store } from "mppx";
import { accessKey, type Org } from "./access.ts";
import { MIN_ORGANISATION_DEPOSIT } from "../domain/organisation-funding.ts";
import { USDC_ISSUER } from "./network.ts";
export class RegistrationError extends Error {
  readonly status: number;
  constructor(message: string, status = 409) {
    super(message);
    this.status = status;
  }
}

type Challenge = {
  wallet: string;
  label: string;
  expires: number;
  nonce: string;
};
export function createRegistrationChallenge(
  secret: string,
  wallet: string,
  label: string,
) {
  if (
    secret.length < 32 ||
    !StrKey.isValidEd25519PublicKey(wallet) ||
    !label.trim() ||
    /[\x00-\x1f\x7f]/.test(label) ||
    label.length > 80
  )
    throw new RegistrationError(
      "Enter a valid organisation name and Stellar account.",
      400,
    );
  const payload: Challenge = {
    wallet,
    label: label.trim(),
    expires: Date.now() + 300000,
    nonce: randomBytes(24).toString("hex"),
  };
  const serialized = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const mac = createHmac("sha256", secret)
    .update("conva:register:" + serialized)
    .digest("base64url");
  return {
    challenge: serialized + "." + mac,
    message: registrationMessage(payload),
  };
}
function registrationMessage(p: Challenge) {
  return (
    "Conva organisation registration\nhttps://conva-ten.vercel.app\nStellar Mainnet wallet: " +
    p.wallet +
    "\nOrganisation: " +
    p.label +
    "\nExpires: " +
    new Date(p.expires).toISOString() +
    "\nNonce: " +
    p.nonce +
    "\nThis verifies wallet ownership only. It does not authorize any payment."
  );
}
export function verifyRegistrationChallenge(
  secret: string,
  challenge: string,
  signature: string,
) {
  const parts = challenge.split(".");
  if (parts.length !== 2 || challenge.length > 1500)
    throw new RegistrationError(
      "Wallet verification is invalid. Start registration again.",
      400,
    );
  const [serialized, mac] = parts;
  const expected = createHmac("sha256", secret)
    .update("conva:register:" + serialized)
    .digest("base64url");
  const a = Buffer.from(mac),
    b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b))
    throw new RegistrationError(
      "Wallet verification is invalid. Start registration again.",
      400,
    );
  const p = JSON.parse(
    Buffer.from(serialized, "base64url").toString("utf8"),
  ) as Challenge;
  if (
    p.expires <= Date.now() ||
    p.expires > Date.now() + 300000 ||
    !StrKey.isValidEd25519PublicKey(p.wallet)
  )
    throw new RegistrationError(
      "Wallet verification expired. Start registration again.",
    );
  const sig = /^[a-f0-9]{128}$/i.test(signature)
    ? Buffer.from(signature, "hex")
    : Buffer.from(signature, "base64");
  const hash = createHash("sha256")
    .update("Stellar Signed Message:\n" + registrationMessage(p))
    .digest();
  if (sig.length !== 64 || !Keypair.fromPublicKey(p.wallet).verify(hash, sig))
    throw new RegistrationError(
      "Wallet ownership signature invalid. Use the selected wallet and try again.",
      401,
    );
  return p;
}
export async function registerWallet(
  config: {
    secret: string;
    store: Store.AtomicStore;
    server: rpc.Server;
    recipient: string;
  },
  challenge: string,
  signature: string,
) {
  const p = verifyRegistrationChallenge(config.secret, challenge, signature);
  if (p.wallet === config.recipient)
    throw new RegistrationError(
      "Use a separate funding wallet, not the Conva recipient.",
    );
  const token = createHmac("sha256", config.secret)
    .update("conva:wallet:admin:v1:" + p.wallet)
    .digest("base64url");
  const existing = (await config.store.get(accessKey(token))) as Org | null;
  if (!existing) {
    if ((await config.server.getNetwork()).passphrase !== Networks.PUBLIC)
      throw new RegistrationError(
        "Mainnet verification is temporarily unavailable. Try again.",
        503,
      );
    let balance;
    try {
      balance = await config.server.getAssetBalance(
        p.wallet,
        new Asset("USDC", USDC_ISSUER),
        Networks.PUBLIC,
      );
    } catch {
      throw new RegistrationError(
        "Could not verify your USDC balance. Check that your Stellar Mainnet wallet has an authorised native USDC trustline, then retry.",
      );
    }
    if (
      !balance.balanceEntry?.authorized ||
      BigInt(balance.balanceEntry.amount) < MIN_ORGANISATION_DEPOSIT
    )
      throw new RegistrationError(
        "New organisations need an authorised Stellar Mainnet USDC balance of at least 0.50 USDC. Add USDC to your wallet and try again.",
      );
  }
  const consumed = await config.store.update(
    "conva:registration:used:" +
      createHash("sha256").update(challenge).digest("hex"),
    (v) =>
      v
        ? { op: "noop", result: false }
        : { op: "set", value: true, result: true },
  );
  if (!consumed)
    throw new RegistrationError(
      "Wallet verification already used. Start registration again to recover your code.",
    );
  if (!existing) {
    const claimed = await config.store.update(
      "conva:registration:wallets",
      (value) => {
        const wallets = Array.isArray(value) ? (value as string[]) : [];
        if (wallets.includes(p.wallet)) return { op: "noop", result: true };
        if (wallets.length >= 3) return { op: "noop", result: false };
        return { op: "set", value: [...wallets, p.wallet], result: true };
      },
    );
    if (!claimed)
      throw new RegistrationError(
        "Pilot registrations are full. Existing organisations can still recover their codes.",
      );
    const record: Org = {
      kind: "organisation",
      label: p.label,
      funder: p.wallet,
      status: "invited",
      expiresAt: Date.now() + 7 * 86400000,
    };
    await config.store.update(accessKey(token), (value) =>
      value
        ? { op: "noop", result: null }
        : { op: "set", value: record, result: null },
    );
  }
  if (
    existing &&
    existing.funder === p.wallet &&
    existing.expiresAt <= Date.now()
  )
    await config.store.update(accessKey(token), (old) => {
      const r = old as Org | null;
      return r?.funder === p.wallet
        ? {
            op: "set",
            value: { ...r, expiresAt: Date.now() + 30 * 86400000 },
            result: null,
          }
        : { op: "noop", result: null };
    });
  return { token };
}
