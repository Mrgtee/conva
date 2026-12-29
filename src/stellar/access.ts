import { createHash, randomBytes } from "node:crypto";
import type { Store } from "mppx";

export type Invite = {
  kind: "viewer";
  owner: string;
  channel: string;
  label: string;
  expiresAt: number;
  maxRequests: number;
  used: number;
  revoked?: boolean;
};
export type Org = {
  kind: "organisation";
  label: string;
  expiresAt: number;
  status: "invited" | "prepared" | "submitted" | "active";
  funder?: string;
  commitmentKey?: string;
  nonce?: string;
  capUnits?: string;
  transactionHash?: string;
  transactionXdr?: string;
  transactionExpires?: number;
  feeStroops?: string;
  channel?: string;
};
export type Access = Invite | Org;

export function tokenHash(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
export const accessKey = (token: string) => "conva:access:" + tokenHash(token);
export function newToken() {
  return randomBytes(32).toString("base64url");
}
export function validToken(token: unknown): token is string {
  return typeof token === "string" && /^[a-zA-Z0-9_-]{43}$/.test(token);
}
export async function readAccess(
  store: Store.AtomicStore,
  token: string,
): Promise<Access | null> {
  if (!validToken(token)) return null;
  const value = (await store.get(accessKey(token))) as Access | null;
  if (
    !value ||
    value.expiresAt <= Date.now() ||
    (value.kind === "viewer" && value.revoked)
  )
    return null;
  return value;
}
export async function issueViewer(
  store: Store.AtomicStore,
  params: {
    owner: string;
    channel: string;
    label: string;
    maxRequests: number;
    hours: number;
  },
) {
  if (
    !Number.isInteger(params.maxRequests) ||
    params.maxRequests < 1 ||
    params.maxRequests > 10 ||
    !Number.isInteger(params.hours) ||
    params.hours < 1 ||
    params.hours > 168 ||
    !params.label.trim() ||
    params.label.length > 80
  )
    throw new Error("Invalid invite limits");
  const token = newToken();
  const record: Invite = {
    kind: "viewer",
    owner: params.owner,
    channel: params.channel,
    label: params.label.trim(),
    expiresAt: Date.now() + params.hours * 3600000,
    maxRequests: params.maxRequests,
    used: 0,
  };
  if (
    !(await store.update(accessKey(token), (current) =>
      current
        ? { op: "noop", result: false }
        : { op: "set", value: record, result: true },
    ))
  )
    throw new Error("Invite collision");
  return {
    token,
    expiresAt: record.expiresAt,
    maxRequests: record.maxRequests,
  };
}
export async function issueOrg(store: Store.AtomicStore, label: string) {
  if (!label.trim() || label.length > 80)
    throw new Error("Invalid organisation label");
  const token = newToken();
  const record: Org = {
    kind: "organisation",
    label: label.trim(),
    status: "invited",
    expiresAt: Date.now() + 7 * 86400000,
  };
  if (
    !(await store.update(accessKey(token), (current) =>
      current
        ? { op: "noop", result: false }
        : { op: "set", value: record, result: true },
    ))
  )
    throw new Error("Registration collision");
  return { token, expiresAt: record.expiresAt };
}
export async function reserveInvite(store: Store.AtomicStore, token: string) {
  return store.update(accessKey(token), (value) => {
    const current = value as Access | null;
    if (
      !current ||
      current.kind !== "viewer" ||
      current.revoked ||
      current.expiresAt <= Date.now() ||
      current.used >= current.maxRequests
    )
      return { op: "noop", result: false };
    return {
      op: "set",
      value: { ...current, used: current.used + 1 },
      result: true,
    };
  });
}
export async function revokeInvite(
  store: Store.AtomicStore,
  token: string,
  owner: string,
) {
  return store.update(accessKey(token), (value) => {
    const current = value as Access | null;
    if (!current || current.kind !== "viewer" || current.owner !== owner)
      return { op: "noop", result: false };
    return { op: "set", value: { ...current, revoked: true }, result: true };
  });
}
export function scopedId(token: string, id: string) {
  const h = tokenHash(token + ":" + id);
  return (
    h.slice(0, 8) +
    "-" +
    h.slice(8, 12) +
    "-" +
    h.slice(12, 16) +
    "-" +
    h.slice(16, 20) +
    "-" +
    h.slice(20, 32)
  );
}
export async function reserveGlobal(
  store: Store.AtomicStore,
  baseline: number,
  cap: number,
) {
  if (
    !Number.isSafeInteger(baseline) ||
    baseline < 0 ||
    !Number.isSafeInteger(cap) ||
    cap < 1 ||
    cap > 100
  )
    throw new Error("Invalid provider budget");
  return store.update("conva:provider:global", (old) => {
    const count = typeof old === "number" ? Math.max(old, baseline) : baseline;
    if (count >= cap) return { op: "noop", result: false };
    return { op: "set", value: count + 1, result: true };
  });
}
