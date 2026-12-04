// The database: one SQLite file, encrypted as a whole (SQLite3 Multiple Ciphers, ChaCha20-Poly1305 per page).
// This is the only module that runs SQL.

import { hkdfSync, randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import Database from 'better-sqlite3-multiple-ciphers';

export type Db = Database.Database;

const SCHEMA_VERSION = '1';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;
`;

/**
 * Stretches the passphrase given at start into the master key of the server.
 * Only a random salt is kept on disk, next to the database. The passphrase and the keys are not.
 */
export function masterKey(dataDir: string, passphrase: string): Buffer {
  mkdirSync(dataDir, { recursive: true });
  const saltFile = join(dataDir, 'server.salt');
  if (!existsSync(saltFile)) writeFileSync(saltFile, randomBytes(16));
  const salt = readFileSync(saltFile);
  // The parameters OWASP gives as the minimum for scrypt. Node needs maxmem raised to allow 128 MiB.
  return scryptSync(passphrase.normalize('NFKC'), salt, 32, { N: 2 ** 17, r: 8, p: 1, maxmem: 256 * 1024 * 1024 });
}

/** One key for each purpose, so that the database key is never used for anything else. */
export function subKey(master: Buffer, purpose: string): Buffer {
  return Buffer.from(hkdfSync('sha256', master, Buffer.alloc(0), purpose, 32));
}

export function databaseKey(master: Buffer): Buffer {
  return subKey(master, 'cq1.server.database');
}

export function openDatabase(dataDir: string, key: Buffer): Db {
  mkdirSync(dataDir, { recursive: true });
  const db = new Database(join(dataDir, 'server.db'));
  // The key has to be the first statement on the connection.
  db.pragma(`key='raw:${key.toString('hex')}'`);
  try {
    // A wrong key is not reported by the pragma. It shows at the first read.
    db.prepare('SELECT count(*) FROM sqlite_master').get();
  } catch {
    db.close();
    throw new Error('The database does not open with this passphrase.');
  }
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(SCHEMA);
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run('schema_version', SCHEMA_VERSION);
  return db;
}
