import assert from 'node:assert/strict';
import test from 'node:test';

import { authKeyOf, isAccountValid, makeBundle, newBoxKeyPair, newSigningKeyPair, signLogin } from '@cq/protocol';

import { bearer, login, register, startTestServer } from './helpers.ts';

test('an account registers, uses its session, logs out and logs in again', async () => {
  const server = await startTestServer();
  try {
    const ioana = await register(server.app, 'ioana', 'Ioana Mureșan');

    const me = await server.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(ioana.token) });
    assert.equal(me.statusCode, 200);
    assert.equal(me.json().id, ioana.id);
    assert.equal(me.json().displayName, 'Ioana Mureșan');
    assert.ok(isAccountValid(me.json()));

    const out = await server.app.inject({ method: 'POST', url: '/v1/auth/logout', headers: bearer(ioana.token) });
    assert.equal(out.statusCode, 204);
    const after = await server.app.inject({ method: 'GET', url: '/v1/me', headers: bearer(ioana.token) });
    assert.equal(after.statusCode, 401);
    assert.equal(after.json().error.code, 'unauthorized');

    const again = await login(server.app, ioana);
    assert.equal(again.statusCode, 200);
    assert.equal(again.json().account.id, ioana.id);
    assert.notEqual(again.json().token, ioana.token);
  } finally {
    await server.close();
  }
});

test('registration refuses a taken user name, a bundle that is not signed and unknown fields', async () => {
  const server = await startTestServer();
  try {
    await register(server.app, 'ioana');

    const signing = newSigningKeyPair();
    const bundle = makeBundle({ username: 'ioana', displayName: 'Another Ioana', kind: 'person' }, signing, await newBoxKeyPair(), Date.now());
    const taken = await server.app.inject({ method: 'POST', url: '/v1/auth/register', payload: { bundle, authKey: authKeyOf('ioana', 'x') } });
    assert.equal(taken.statusCode, 409);
    assert.equal(taken.json().error.code, 'username_taken');

    const forged = { ...makeBundle({ username: 'bogdan', displayName: 'Bogdan', kind: 'person' }, signing, await newBoxKeyPair(), Date.now()), kind: 'agent' };
    const unsigned = await server.app.inject({ method: 'POST', url: '/v1/auth/register', payload: { bundle: forged, authKey: authKeyOf('bogdan', 'x') } });
    assert.equal(unsigned.statusCode, 422);
    assert.equal(unsigned.json().error.code, 'invalid_keys');

    const extra = await server.app.inject({
      method: 'POST',
      url: '/v1/auth/register',
      payload: { bundle: makeBundle({ username: 'carla', displayName: 'Carla', kind: 'person' }, signing, await newBoxKeyPair(), Date.now()), authKey: authKeyOf('carla', 'x'), admin: true },
    });
    assert.equal(extra.statusCode, 422);
    assert.equal(extra.json().error.code, 'invalid_input');
  } finally {
    await server.close();
  }
});

test('login needs the password and the key of the device, and a challenge works once', async () => {
  const server = await startTestServer();
  try {
    const ioana = await register(server.app, 'ioana');

    const wrongPassword = await login(server.app, { ...ioana, password: 'a wrong password' });
    assert.equal(wrongPassword.statusCode, 401);
    assert.equal(wrongPassword.json().error.code, 'bad_credentials');

    // The stolen password, used from a device that holds other keys.
    const otherDevice = await login(server.app, { ...ioana, signing: newSigningKeyPair() });
    assert.equal(otherDevice.statusCode, 401);
    assert.equal(otherDevice.json().error.code, 'bad_credentials');

    const unknown = await login(server.app, { username: 'nobody', password: 'x', signing: newSigningKeyPair() });
    assert.equal(unknown.statusCode, 401);

    const challenge = (await server.app.inject({ method: 'POST', url: '/v1/auth/challenge', payload: { username: 'ioana' } })).json().challenge as string;
    const payload = { username: 'ioana', authKey: authKeyOf('ioana', ioana.password), challenge, sig: signLogin('ioana', challenge, ioana.signing.secretKey) };
    assert.equal((await server.app.inject({ method: 'POST', url: '/v1/auth/login', payload })).statusCode, 200);
    assert.equal((await server.app.inject({ method: 'POST', url: '/v1/auth/login', payload })).statusCode, 401);
  } finally {
    await server.close();
  }
});

test('the directory finds accounts by name and needs a session', async () => {
  const server = await startTestServer();
  try {
    const ioana = await register(server.app, 'ioana', 'Ioana Mureșan');
    const bogdan = await register(server.app, 'bogdan', 'Bogdan Ionescu');

    const closed = await server.app.inject({ method: 'GET', url: '/v1/accounts?search=bog' });
    assert.equal(closed.statusCode, 401);

    const found = await server.app.inject({ method: 'GET', url: '/v1/accounts?search=bog', headers: bearer(ioana.token) });
    assert.equal(found.statusCode, 200);
    assert.deepEqual(found.json().accounts.map((account: { id: string }) => account.id), [bogdan.id]);
    assert.ok(isAccountValid(found.json().accounts[0]));

    const byDisplayName = await server.app.inject({ method: 'GET', url: `/v1/accounts?search=${encodeURIComponent('Mureș')}`, headers: bearer(bogdan.token) });
    assert.deepEqual(byDisplayName.json().accounts.map((account: { id: string }) => account.id), [ioana.id]);

    const everyone = await server.app.inject({ method: 'GET', url: '/v1/accounts', headers: bearer(ioana.token) });
    assert.equal(everyone.json().accounts.length, 2);
    const wildcard = await server.app.inject({ method: 'GET', url: '/v1/accounts?search=%25', headers: bearer(ioana.token) });
    assert.equal(wildcard.json().accounts.length, 0);

    const one = await server.app.inject({ method: 'GET', url: `/v1/accounts/${bogdan.id}`, headers: bearer(ioana.token) });
    assert.equal(one.json().username, 'bogdan');
    const missing = await server.app.inject({ method: 'GET', url: `/v1/accounts/${'A'.repeat(22)}`, headers: bearer(ioana.token) });
    assert.equal(missing.statusCode, 404);
    assert.equal(missing.json().error.code, 'not_found');
  } finally {
    await server.close();
  }
});

test('the API documentation lists the routes', async () => {
  const server = await startTestServer();
  try {
    const spec = (await server.app.inject({ method: 'GET', url: '/docs/json' })).json();
    for (const path of ['/v1/auth/register', '/v1/auth/challenge', '/v1/auth/login', '/v1/auth/logout', '/v1/me', '/v1/accounts']) {
      assert.ok(spec.paths[path], `${path} is documented`);
    }
    assert.equal(spec.paths['/health'], undefined);
  } finally {
    await server.close();
  }
});
