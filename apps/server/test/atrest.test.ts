import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

import { randomBytes, signRoster, toB64u } from '@cq/protocol';

import { auditEntries } from '../src/db.ts';
import { bearer, register, startTestServer } from './helpers.ts';
import type { Device } from './helpers.ts';

test('the files of an open database show no name of an account or of a group, no audit action and no SQLite header, and the same search finds them all once the encryption is taken off', async () => {
  const server = await startTestServer();
  try {
    // The texts are long on purpose: a short one could turn up by chance among random bytes.
    const people = { 'username-ana-48213': 'Display Ana 48213', 'username-bogdan-48213': 'Display Bogdan 48213', 'username-carla-48213': 'Display Carla 48213' };
    const devices: Device[] = [];
    for (const [username, displayName] of Object.entries(people)) devices.push(await register(server.app, username, displayName));
    const [ana, bogdan, carla] = devices;
    const group = signRoster(
      { salt: toB64u(randomBytes(16)), version: 1, leader: ana.id, name: 'Group Name 48213', members: [[ana.id, 'leader'], [bogdan.id, 'member'], [carla.id, 'member']] },
      ana.signing.secretKey,
    );
    assert.equal((await server.app.inject({ method: 'POST', url: '/v1/groups', headers: bearer(ana.token), payload: group })).statusCode, 201);
    // Each of the four requests left an entry in the audit log, and the action of an entry is stored as text, like a name.
    const action = auditEntries(server.db)[0].action;
    const stored = [...Object.keys(people), ...Object.values(people), group.roster.name, action, 'SQLite format 3'];

    // The database, and its write-ahead file, where the pages written last are until the database is closed.
    const onDisk = () => ['server.db', 'server.db-wal'].map((name) => ({ name, bytes: readFileSync(join(server.dataDir, name)) }));
    for (const { name, bytes } of onDisk()) {
      for (const text of stored) assert.equal(bytes.includes(text), false, `"${text}" in ${name}`);
    }

    // The control. An empty key rewrites the database without encryption, and the same search then finds every text.
    // Finding none above is therefore the work of the encryption, and not of the way the search is written.
    server.db.pragma("rekey=''");
    const plain = Buffer.concat(onDisk().map(({ bytes }) => bytes));
    for (const text of stored) assert.equal(plain.includes(text), true, `"${text}" in the plain files`);
  } finally {
    await server.close();
  }
});
