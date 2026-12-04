// An account: its keys, its id, its signed key bundle, the two proofs of a login, and the statement that closes it.

import { hkdfSha256, sha256, sign, signingPublicKey, verify } from './crypto.ts';
import type { KeyPair } from './crypto.ts';
import { fromB64u, signingInput, toB64u, toHex, utf8 } from './encoding.ts';
import type { Account, Closing, KeyBundle, Kind } from './schemas.ts';

/** The private keys of an account. They stay on the device that made them. */
export type AccountKeys = { signSecret: Uint8Array; boxSecret: Uint8Array };

const ID_BYTES = 16;

/** The id of an account is the fingerprint of its signing key: the first 16 bytes of its SHA-256 hash. */
export function accountIdOf(signPub: Uint8Array): string {
  return toB64u(sha256(signPub).subarray(0, ID_BYTES));
}

/** The same 16 bytes, as 8 groups of 4 hexadecimal digits, for two people to compare. */
export function fingerprintOf(accountId: string): string {
  return (toHex(fromB64u(accountId)).match(/.{4}/g) ?? []).join(' ');
}

type BundleFields = Omit<KeyBundle, 'sig'>;

function bundleInput(bundle: BundleFields): Uint8Array {
  return signingInput('cq1.keys', bundle.username, bundle.displayName, bundle.kind, bundle.signPub, bundle.boxPub, bundle.createdAt);
}

/** Signs the public keys together with the names and the kind, so that none of them can be swapped later. */
export function makeBundle(
  names: { username: string; displayName: string; kind: Kind },
  signing: KeyPair,
  box: KeyPair,
  createdAt: number,
): KeyBundle {
  const fields: BundleFields = { ...names, signPub: toB64u(signing.publicKey), boxPub: toB64u(box.publicKey), createdAt };
  return { ...fields, sig: toB64u(sign(bundleInput(fields), signing.secretKey)) };
}

/** Whether the bundle is signed by the signing key it carries. */
export function isBundleValid(bundle: KeyBundle): boolean {
  try {
    return verify(fromB64u(bundle.sig), bundleInput(bundle), fromB64u(bundle.signPub));
  } catch {
    return false;
  }
}

function closingInput(accountId: string, closedAt: number): Uint8Array {
  return signingInput('cq1.close', accountId, closedAt);
}

/**
 * The statement with which a device closes its account. The device signs it before it deletes the private keys:
 * afterwards nobody can prove that the request comes from the account.
 */
export function signClosing(accountId: string, closedAt: number, signSecret: Uint8Array): Closing {
  return { account: accountId, closedAt, sig: toB64u(sign(closingInput(accountId, closedAt), signSecret)) };
}

/** Whether a closing statement is signed by this key, for the account and the time it names. */
export function isClosingValid(closing: Closing, signPub: string): boolean {
  try {
    return verify(fromB64u(closing.sig), closingInput(closing.account, closing.closedAt), fromB64u(signPub));
  } catch {
    return false;
  }
}

/**
 * Whether an account, as the server presents it, can be trusted to be what its id says:
 * the id is the fingerprint of the signing key, and that key signed everything else.
 * That includes the mark of a closed account, which is its closing statement, so a server cannot close an account by itself.
 */
export function isAccountValid(account: Account): boolean {
  const { id, closed, ...bundle } = account;
  try {
    if (id !== accountIdOf(fromB64u(bundle.signPub)) || !isBundleValid(bundle)) return false;
    return closed === undefined || isClosingValid({ account: id, closedAt: closed.at, sig: closed.sig }, bundle.signPub);
  } catch {
    return false;
  }
}

/**
 * What the device sends to the server in place of the password.
 * HKDF is fast: this keeps the password itself off the server, and it does not slow down guessing.
 * The server stretches the result with scrypt before it stores anything.
 */
export function authKeyOf(username: string, password: string): string {
  return toB64u(hkdfSha256(utf8(password.normalize('NFKC')), utf8(`cq1.auth.${username}`), new Uint8Array(0), 32));
}

function loginInput(username: string, challenge: string): Uint8Array {
  return signingInput('cq1.login', username, challenge);
}

/** The proof that the device holds the private signing key of the account. */
export function signLogin(username: string, challenge: string, signSecret: Uint8Array): string {
  return toB64u(sign(loginInput(username, challenge), signSecret));
}

export function isLoginSignatureValid(username: string, challenge: string, sig: string, signPub: string): boolean {
  try {
    return verify(fromB64u(sig), loginInput(username, challenge), fromB64u(signPub));
  } catch {
    return false;
  }
}

/** Whether a set of private keys belongs to an account. */
export function keysMatchAccount(keys: AccountKeys, account: Account): boolean {
  return toB64u(signingPublicKey(keys.signSecret)) === account.signPub;
}
