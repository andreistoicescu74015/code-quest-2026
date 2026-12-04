import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import { randomBytes, toB64u } from '@cq/protocol';

import { auditEntries } from '../src/db.ts';
import { bearer, login, register, startTestServer } from './helpers.ts';

const AUTH_ROUTES = ['/v1/auth/register', '/v1/auth/challenge', '/v1/auth/login'];

test('the three routes of authentication share one count for an address, and the request over it is refused with 429', async () => {
  const server = await startTestServer({ limits: { auth: 3, other: 300, windowMs: 60_000 } });
  try {
    const post = (url: string, payload: object, remoteAddress?: string) => server.app.inject({ method: 'POST', url, payload, remoteAddress });
    // A registration, then the two requests of a login: one request to each of the three routes.
    const ana = await register(server.app, 'ana');
    assert.equal((await login(server.app, ana)).statusCode, 200);

    // The fourth request is refused whichever of the three it goes to. An empty body would be refused
    // with 422 if it were read: the limit comes before anything else is done with a request.
    for (const url of AUTH_ROUTES) {
      const refused = await post(url, {});
      assert.equal(refused.statusCode, 429, url);
      assert.deepEqual(Object.keys(refused.json().error), ['code', 'message']);
      assert.equal(refused.json().error.code, 'rate_limited');
      // The header gives the seconds until the window ends.
      const retryAfter = Number(refused.headers['retry-after']);
      assert.ok(Number.isInteger(retryAfter) && retryAfter >= 1 && retryAfter <= 60, `Retry-After: ${refused.headers['retry-after']}`);
    }

    // The log has the two refusals among the routes it records. A challenge is not one of them.
    const logged = auditEntries(server.db).map(({ action, account_id, target, outcome, ip }) => ({ action, account: account_id, target, outcome, ip }));
    assert.deepEqual(logged, [
      { action: 'auth.register', account: null, target: ana.id, outcome: 'ok', ip: '127.0.0.1' },
      { action: 'auth.login', account: ana.id, target: ana.id, outcome: 'ok', ip: '127.0.0.1' },
      { action: 'auth.register', account: null, target: null, outcome: 'rate_limited', ip: '127.0.0.1' },
      { action: 'auth.login', account: null, target: null, outcome: 'rate_limited', ip: '127.0.0.1' },
    ]);

    // Another address has a count of its own.
    assert.equal((await post('/v1/auth/challenge', { username: 'ana' }, '10.0.0.2')).statusCode, 200);
    assert.equal((await post('/v1/auth/challenge', { username: 'ana' })).statusCode, 429);
  } finally {
    await server.close();
  }
});

test('when the window has passed, the same address is served again', async () => {
  const windowMs = 400;
  const server = await startTestServer({ limits: { auth: 2, other: 300, windowMs } });
  try {
    const challenge = async (): Promise<number> => (await server.app.inject({ method: 'POST', url: '/v1/auth/challenge', payload: { username: 'ana' } })).statusCode;

    assert.deepEqual([await challenge(), await challenge(), await challenge()], [200, 200, 429]);
    // The window started with the first request, so by now it is over.
    await sleep(windowMs);
    assert.equal(await challenge(), 200);
  } finally {
    await server.close();
  }
});

test('/health is answered however often it is asked', async () => {
  const server = await startTestServer({ limits: { auth: 2, other: 2, windowMs: 60_000 } });
  try {
    const get = async (url: string): Promise<number> => (await server.app.inject({ method: 'GET', url })).statusCode;

    // Another route answers this address twice, here with the refusal of a request without a session, and then no more.
    assert.deepEqual([await get('/v1/me'), await get('/v1/me'), await get('/v1/me')], [401, 401, 429]);
    for (let asked = 0; asked < 10; asked += 1) assert.equal(await get('/health'), 200);
  } finally {
    await server.close();
  }
});

test('on the other routes a session has a count of its own, and a request without one is counted for its address', async () => {
  const server = await startTestServer({ limits: { auth: 60, other: 2, windowMs: 60_000 } });
  try {
    const ana = await register(server.app, 'ana');
    const bogdan = await register(server.app, 'bogdan');
    const me = async (headers = {}, remoteAddress?: string): Promise<number> => (await server.app.inject({ method: 'GET', url: '/v1/me', headers, remoteAddress })).statusCode;

    assert.deepEqual([await me(bearer(ana.token)), await me(bearer(ana.token)), await me(bearer(ana.token))], [200, 200, 429]);
    // Bogdan asks from the same address and is served: the count of Ana is hers alone.
    assert.equal(await me(bearer(bogdan.token)), 200);
    // The count belongs to the session, so another address does not give Ana a new one.
    assert.equal(await me(bearer(ana.token), '10.0.0.2'), 429);

    // Without a session the address is counted, apart from the sessions behind it.
    assert.deepEqual([await me(), await me(), await me()], [401, 401, 429]);
    // A token that opens no session adds to the count of its address. A count for each made-up token would be no limit.
    assert.equal(await me(bearer(toB64u(randomBytes(32)))), 429);
    assert.equal(await me(bearer(toB64u(randomBytes(32))), '10.0.0.3'), 401);
  } finally {
    await server.close();
  }
});
