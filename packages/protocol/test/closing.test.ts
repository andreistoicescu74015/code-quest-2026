import assert from 'node:assert/strict';
import test from 'node:test';

import {
  Account,
  accountIdOf,
  AccountState,
  Closing,
  fromB64u,
  isAccountValid,
  isClosingValid,
  KeyBundle,
  makeBundle,
  newBoxKeyPair,
  newSigningKeyPair,
  sign,
  signClosing,
  signingInput,
  toB64u,
} from '../src/index.ts';

const CLOSED_AT = 1_796_400_000_000;

async function newAccount(username = 'ioana') {
  const signing = newSigningKeyPair();
  const box = await newBoxKeyPair();
  const bundle = makeBundle({ username, displayName: 'Ioana Mureșan', kind: 'person' }, signing, box, 1_796_390_000_000);
  const account: Account = { ...bundle, id: accountIdOf(signing.publicKey) };
  return { signing, bundle, account };
}

/** An account as a server presents it once it is closed: with the time and the signature of a closing statement. */
function marked(account: Account, closing: Closing): Account {
  return { ...account, closed: { at: closing.closedAt, sig: closing.sig } };
}

/** The same signature with one bit changed. */
function changed(sig: string): string {
  const bytes = fromB64u(sig);
  bytes[0] ^= 1;
  return toB64u(bytes);
}

test('a closing statement verifies with the signing key of its account and matches its schema', async () => {
  const { signing, account } = await newAccount();
  const closing = signClosing(account.id, CLOSED_AT, signing.secretKey);
  assert.equal(closing.account, account.id);
  assert.equal(closing.closedAt, CLOSED_AT);
  assert.ok(isClosingValid(closing, account.signPub));
  assert.deepEqual(Closing.parse(closing), closing);
  assert.equal(Closing.safeParse({ ...closing, extra: true }).success, false);
  assert.equal(Closing.safeParse({ ...closing, closedAt: -1 }).success, false);
});

test('a closing statement fails for another account, another time, another key and a changed signature', async () => {
  const { signing, account } = await newAccount();
  const other = await newAccount('other');
  const closing = signClosing(account.id, CLOSED_AT, signing.secretKey);

  assert.equal(isClosingValid({ ...closing, account: other.account.id }, account.signPub), false);
  assert.equal(isClosingValid({ ...closing, closedAt: CLOSED_AT + 1 }, account.signPub), false);
  assert.equal(isClosingValid(closing, other.account.signPub), false);
  assert.equal(isClosingValid({ ...closing, sig: changed(closing.sig) }, account.signPub), false);
  assert.equal(isClosingValid({ ...closing, sig: 'not a signature' }, account.signPub), false);

  // Somebody else signs a statement that names this account.
  assert.equal(isClosingValid(signClosing(account.id, CLOSED_AT, other.signing.secretKey), account.signPub), false);
  // A signature that the account made over the same two values under another label does not close it.
  const otherLabel = toB64u(sign(signingInput('cq1.login', account.id, CLOSED_AT), signing.secretKey));
  assert.equal(isClosingValid({ ...closing, sig: otherLabel }, account.signPub), false);
});

test('an account with a valid closed mark is valid', async () => {
  const { signing, bundle, account } = await newAccount();
  const closed = marked(account, signClosing(account.id, CLOSED_AT, signing.secretKey));
  assert.ok(isAccountValid(closed));
  assert.deepEqual(Account.parse(closed), closed);
  // The mark is not part of the key bundle, which stays as the account signed it at registration.
  assert.deepEqual(KeyBundle.parse(bundle), bundle);
  assert.equal(KeyBundle.safeParse({ ...bundle, closed: closed.closed }).success, false);
});

test('an account with a forged closed mark is refused', async () => {
  const { signing, account } = await newAccount();
  const other = await newAccount('other');
  const closing = signClosing(account.id, CLOSED_AT, signing.secretKey);
  const closed = marked(account, closing);

  // What a server can make without the key of the account: a mark signed with a key of its own,
  // and the real closing statement of another account.
  assert.equal(isAccountValid(marked(account, signClosing(account.id, CLOSED_AT, other.signing.secretKey))), false);
  assert.equal(isAccountValid(marked(account, signClosing(other.account.id, CLOSED_AT, other.signing.secretKey))), false);
  // A real mark with its time or its signature changed.
  assert.equal(isAccountValid({ ...closed, closed: { at: CLOSED_AT + 1, sig: closing.sig } }), false);
  assert.equal(isAccountValid({ ...closed, closed: { at: CLOSED_AT, sig: changed(closing.sig) } }), false);
  assert.equal(isAccountValid({ ...closed, closed: { at: CLOSED_AT, sig: 'not a signature' } }), false);
  // A real mark does not make up for a key bundle that fails.
  assert.equal(isAccountValid({ ...closed, displayName: 'Ioana Muresan' }), false);
  assert.equal(isAccountValid({ ...closed, id: other.account.id }), false);
});

test('an account without the mark is judged as before', async () => {
  const { account } = await newAccount();
  const other = await newAccount('other');
  assert.ok(isAccountValid(account));
  assert.ok(isAccountValid({ ...account, closed: undefined }));
  assert.deepEqual(Account.parse(account), account);
  assert.equal('closed' in Account.parse(account), false);
  assert.equal(isAccountValid({ ...account, id: other.account.id }), false);
  assert.equal(isAccountValid({ ...account, kind: 'agent' }), false);
});

test('the schema of the state of an account holds open or closed and nothing else', () => {
  assert.deepEqual(AccountState.parse({ state: 'open' }), { state: 'open' });
  assert.deepEqual(AccountState.parse({ state: 'closed' }), { state: 'closed' });
  assert.equal(AccountState.safeParse({ state: 'deleted' }).success, false);
  assert.equal(AccountState.safeParse({ state: 'open', since: 1 }).success, false);
});
