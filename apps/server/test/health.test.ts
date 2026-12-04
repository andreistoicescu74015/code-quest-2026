import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

import { buildApp } from '../src/app.ts';
import { auditKey, databaseKey, masterKey, openDatabase } from '../src/db.ts';

function temporaryDataDir(): string {
  return mkdtempSync(join(tmpdir(), 'cq-server-'));
}

test('GET /health answers from the encrypted database', async () => {
  const dataDir = temporaryDataDir();
  const master = masterKey(dataDir, 'a passphrase for the test');
  const db = openDatabase(dataDir, databaseKey(master));
  const app = await buildApp(db, auditKey(master), { log: false });
  try {
    const response = await app.inject({ method: 'GET', url: '/health' });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().status, 'ok');
    assert.equal(response.headers['x-content-type-options'], 'nosniff');
    assert.equal(response.headers['strict-transport-security'], undefined);

    const fromBrowser = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'http://localhost:8081' } });
    assert.equal(fromBrowser.headers['access-control-allow-origin'], 'http://localhost:8081');
    const fromElsewhere = await app.inject({ method: 'GET', url: '/health', headers: { origin: 'http://example.com' } });
    assert.equal(fromElsewhere.headers['access-control-allow-origin'], undefined);
  } finally {
    await app.close();
    db.close();
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('the database file is unreadable without the passphrase', () => {
  const dataDir = temporaryDataDir();
  const marker = 'PLAINTEXT-MARKER-12345';
  try {
    const db = openDatabase(dataDir, databaseKey(masterKey(dataDir, 'the right passphrase')));
    db.prepare('INSERT INTO meta (key, value) VALUES (?, ?)').run('marker', marker);
    db.close();

    const file = readFileSync(join(dataDir, 'server.db'));
    assert.notEqual(file.subarray(0, 15).toString('latin1'), 'SQLite format 3');
    assert.equal(file.includes(marker), false);

    assert.throws(
      () => openDatabase(dataDir, databaseKey(masterKey(dataDir, 'another passphrase'))),
      /does not open with this passphrase/,
    );

    const again = openDatabase(dataDir, databaseKey(masterKey(dataDir, 'the right passphrase')));
    const row = again.prepare('SELECT value FROM meta WHERE key = ?').get('marker') as { value: string };
    assert.equal(row.value, marker);
    again.close();
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});

test('a database written in an older format is refused at start, with the reason', () => {
  const dataDir = temporaryDataDir();
  try {
    const key = databaseKey(masterKey(dataDir, 'a passphrase for the test'));
    const db = openDatabase(dataDir, key);
    // As a server from before the change of the key format left it.
    db.prepare("UPDATE meta SET value = '4' WHERE key = 'schema_version'").run();
    db.close();

    assert.throws(() => openDatabase(dataDir, key), /written in format 4 .* empty data folder/);
    // The refusal changed nothing: the file still says what wrote it.
    assert.throws(() => openDatabase(dataDir, key), /written in format 4/);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
