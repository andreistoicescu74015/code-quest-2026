import assert from 'node:assert/strict';
import test from 'node:test';

import {
  accountIdOf,
  authKeyOf,
  fingerprintOf,
  isAccountValid,
  isBundleValid,
  isLoginSignatureValid,
  KeyBundle,
  keysMatchAccount,
  makeBundle,
  newBoxKeyPair,
  newSigningKeyPair,
  randomBytes,
  signLogin,
  toB64u,
} from '../src/index.ts';

async function newAccount(username = 'ioana') {
  const signing = newSigningKeyPair();
  const box = await newBoxKeyPair();
  const bundle = makeBundle({ username, displayName: 'Ioana Mureșan', kind: 'person' }, signing, box, 1_796_390_000_000);
  return { signing, box, bundle, account: { ...bundle, id: accountIdOf(signing.publicKey) } };
}

test('a key bundle is valid as made and matches its schema', async () => {
  const { bundle, account } = await newAccount();
  assert.ok(isBundleValid(bundle));
  assert.ok(isAccountValid(account));
  assert.deepEqual(KeyBundle.parse(bundle), bundle);
});

test('changing any signed field of a bundle makes it invalid', async () => {
  const { bundle } = await newAccount();
  const other = await newAccount('other');
  const changes: Partial<typeof bundle>[] = [
    { username: 'bogdan' },
    { displayName: 'Ioana Muresan' },
    { kind: 'agent' },
    { boxPub: other.bundle.boxPub },
    { signPub: other.bundle.signPub },
    { createdAt: bundle.createdAt + 1 },
  ];
  for (const change of changes) assert.equal(isBundleValid({ ...bundle, ...change }), false, JSON.stringify(change));
});

test('an account is refused when its id is not the fingerprint of its signing key', async () => {
  const { account } = await newAccount();
  const other = await newAccount('other');
  assert.equal(isAccountValid({ ...account, id: other.account.id }), false);
  // A whole bundle of somebody else under the id of this account is refused too.
  assert.equal(isAccountValid({ ...other.account, id: account.id }), false);
});

test('the id is 16 bytes and the fingerprint is 8 groups of 4 hexadecimal digits', async () => {
  const { account } = await newAccount();
  assert.equal(account.id.length, 22);
  assert.match(fingerprintOf(account.id), /^([0-9a-f]{4} ){7}[0-9a-f]{4}$/);
});

test('the authentication key depends on the password and on the user name', () => {
  assert.equal(authKeyOf('ioana', 'correct horse'), authKeyOf('ioana', 'correct horse'));
  assert.notEqual(authKeyOf('ioana', 'correct horse'), authKeyOf('ioana', 'correct horsf'));
  assert.notEqual(authKeyOf('ioana', 'correct horse'), authKeyOf('bogdan', 'correct horse'));
  assert.equal(authKeyOf('ioana', 'correct horse').length, 43);
});

test('a login signature is valid only for its user name, its challenge and its key', async () => {
  const { signing, bundle } = await newAccount();
  const challenge = toB64u(randomBytes(32));
  const sig = signLogin('ioana', challenge, signing.secretKey);
  assert.ok(isLoginSignatureValid('ioana', challenge, sig, bundle.signPub));
  assert.equal(isLoginSignatureValid('bogdan', challenge, sig, bundle.signPub), false);
  assert.equal(isLoginSignatureValid('ioana', toB64u(randomBytes(32)), sig, bundle.signPub), false);
  assert.equal(isLoginSignatureValid('ioana', challenge, sig, (await newAccount()).bundle.signPub), false);
  assert.equal(isLoginSignatureValid('ioana', challenge, 'not a signature', bundle.signPub), false);
});

test('private keys are matched to the account they belong to', async () => {
  const mine = await newAccount();
  const other = await newAccount('other');
  const keys = { signSecret: mine.signing.secretKey, boxSecret: mine.box.secretKey };
  assert.ok(keysMatchAccount(keys, mine.account));
  assert.equal(keysMatchAccount(keys, other.account), false);
});
