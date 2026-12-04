// The database: one SQLite file, encrypted as a whole (SQLite3 Multiple Ciphers, ChaCha20-Poly1305 per page).
// This is the only module that runs SQL.

import { hkdfSync, randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import Database from 'better-sqlite3-multiple-ciphers';

export type Db = Database.Database;

const SCHEMA_VERSION = '2';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS account (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('person', 'agent')),
    sign_pub BLOB NOT NULL,
    box_pub BLOB NOT NULL,
    keys_created_at INTEGER NOT NULL,
    keys_sig BLOB NOT NULL,
    auth_salt BLOB NOT NULL,
    auth_hash BLOB NOT NULL,
    created_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS session (
    token_hash BLOB PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES account (id),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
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

// Accounts

export type AccountRow = {
  id: string;
  username: string;
  display_name: string;
  kind: 'person' | 'agent';
  sign_pub: Buffer;
  box_pub: Buffer;
  keys_created_at: number;
  keys_sig: Buffer;
  auth_salt: Buffer;
  auth_hash: Buffer;
  created_at: number;
};

/** Stores a new account. Returns false when its id or its user name already exists. */
export function insertAccount(db: Db, account: AccountRow): boolean {
  const result = db
    .prepare(
      `INSERT OR IGNORE INTO account
         (id, username, display_name, kind, sign_pub, box_pub, keys_created_at, keys_sig, auth_salt, auth_hash, created_at)
       VALUES
         (@id, @username, @display_name, @kind, @sign_pub, @box_pub, @keys_created_at, @keys_sig, @auth_salt, @auth_hash, @created_at)`,
    )
    .run(account);
  return result.changes === 1;
}

export function accountByUsername(db: Db, username: string): AccountRow | undefined {
  return db.prepare('SELECT * FROM account WHERE username = ?').get(username) as AccountRow | undefined;
}

export function accountById(db: Db, id: string): AccountRow | undefined {
  return db.prepare('SELECT * FROM account WHERE id = ?').get(id) as AccountRow | undefined;
}

/** Accounts whose user name or display name contains the text. An empty text lists the directory. */
export function searchAccounts(db: Db, text: string, limit: number): AccountRow[] {
  const pattern = `%${text.replace(/[\\%_]/g, '\\$&')}%`;
  return db
    .prepare(
      `SELECT * FROM account
       WHERE username LIKE @pattern ESCAPE '\\' OR display_name LIKE @pattern ESCAPE '\\'
       ORDER BY display_name, username
       LIMIT @limit`,
    )
    .all({ pattern, limit }) as AccountRow[];
}

// Sessions

export function insertSession(db: Db, tokenHash: Buffer, accountId: string, now: number, expiresAt: number): void {
  db.prepare('INSERT INTO session (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(tokenHash, accountId, now, expiresAt);
}

/** The account of a session that has not expired. */
export function accountOfSession(db: Db, tokenHash: Buffer, now: number): AccountRow | undefined {
  return db
    .prepare(
      `SELECT account.* FROM session JOIN account ON account.id = session.account_id
       WHERE session.token_hash = ? AND session.expires_at > ?`,
    )
    .get(tokenHash, now) as AccountRow | undefined;
}

export function deleteSession(db: Db, tokenHash: Buffer): void {
  db.prepare('DELETE FROM session WHERE token_hash = ?').run(tokenHash);
}
