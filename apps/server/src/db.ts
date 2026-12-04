// The database: one SQLite file, encrypted as a whole (SQLite3 Multiple Ciphers, ChaCha20-Poly1305 per page).
// This is the only module that runs SQL.

import { hkdfSync, randomBytes, scryptSync } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import Database from 'better-sqlite3-multiple-ciphers';

export type Db = Database.Database;

/**
 * Version 5 changed the format of the stored keys: the public encryption key of an account and a wrapped
 * task key have other lengths than before. A database written by an older version cannot be read by this one.
 * A table that is only added leaves the version as it is: a database from before it gets the table when it is opened.
 */
const SCHEMA_VERSION = '5';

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

  CREATE TABLE IF NOT EXISTS account_closing (
    account_id TEXT PRIMARY KEY REFERENCES account (id),
    closed_at INTEGER NOT NULL,
    sig BLOB NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS session (
    token_hash BLOB PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES account (id),
    created_at INTEGER NOT NULL,
    expires_at INTEGER NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS "group" (
    id TEXT PRIMARY KEY,
    leader_id TEXT NOT NULL REFERENCES account (id),
    version INTEGER NOT NULL,
    roster TEXT NOT NULL,
    roster_sig BLOB NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS group_member (
    group_id TEXT NOT NULL REFERENCES "group" (id),
    account_id TEXT NOT NULL REFERENCES account (id),
    role TEXT NOT NULL CHECK (role IN ('leader', 'member')),
    PRIMARY KEY (group_id, account_id)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS task (
    id TEXT PRIMARY KEY,
    creator_id TEXT NOT NULL REFERENCES account (id),
    created_at INTEGER NOT NULL,
    head_seq INTEGER NOT NULL,
    head_hash BLOB NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS task_event (
    change_id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id TEXT NOT NULL REFERENCES task (id),
    seq INTEGER NOT NULL,
    prev BLOB NOT NULL,
    hash BLOB NOT NULL,
    author_id TEXT NOT NULL REFERENCES account (id),
    created_at INTEGER NOT NULL,
    received_at INTEGER NOT NULL,
    recipients TEXT NOT NULL,
    nonce BLOB NOT NULL,
    ciphertext BLOB NOT NULL,
    sig BLOB NOT NULL,
    UNIQUE (task_id, seq)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS task_grant (
    task_id TEXT NOT NULL REFERENCES task (id),
    account_id TEXT NOT NULL REFERENCES account (id),
    wrap BLOB NOT NULL,
    change_id INTEGER NOT NULL REFERENCES task_event (change_id),
    PRIMARY KEY (task_id, account_id)
  ) STRICT;

  CREATE INDEX IF NOT EXISTS task_grant_by_account ON task_grant (account_id);

  CREATE TABLE IF NOT EXISTS audit_entry (
    id INTEGER PRIMARY KEY,
    at INTEGER NOT NULL,
    account_id TEXT REFERENCES account (id),
    action TEXT NOT NULL,
    target TEXT,
    outcome TEXT NOT NULL,
    ip TEXT NOT NULL,
    prev_mac BLOB NOT NULL,
    mac BLOB NOT NULL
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

export function auditKey(master: Buffer): Buffer {
  return subKey(master, 'cq1.server.audit');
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
  const written = (db.prepare("SELECT value FROM meta WHERE key = 'schema_version'").get() as { value: string } | undefined)?.value;
  // Said at start, in one line, and not by a failed request later: the old rows no longer fit what the routes answer with.
  if (written !== undefined && written !== SCHEMA_VERSION) {
    db.close();
    throw new Error(`The database was written in format ${written} and this server reads format ${SCHEMA_VERSION}. Start with an empty data folder.`);
  }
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

// Closed accounts. A closing adds a row to account_closing and leaves the row of the account as it is, with its
// keys and its user name: the events that the account signed still have to verify, and its name stays taken.

export type ClosingRow = { account_id: string; closed_at: number; sig: Buffer };

/** The closing statement of an account, when the account is closed. */
export function closingOf(db: Db, accountId: string): ClosingRow | undefined {
  return db.prepare('SELECT * FROM account_closing WHERE account_id = ?').get(accountId) as ClosingRow | undefined;
}

/** Stores the closing statement of an account and ends every session it has, in one transaction. */
export function closeAccount(db: Db, closing: ClosingRow): void {
  db.transaction(() => {
    db.prepare('INSERT INTO account_closing (account_id, closed_at, sig) VALUES (@account_id, @closed_at, @sig)').run(closing);
    db.prepare('DELETE FROM session WHERE account_id = ?').run(closing.account_id);
  })();
}

// Tasks. The server stores the events of a task without being able to read their bodies.

export type EventRow = {
  change_id: number;
  task_id: string;
  seq: number;
  prev: Buffer;
  hash: Buffer;
  author_id: string;
  created_at: number;
  received_at: number;
  /** A JSON list of account ids, as signed by the author. */
  recipients: string;
  nonce: Buffer;
  ciphertext: Buffer;
  sig: Buffer;
};

export type NewEvent = Omit<EventRow, 'change_id' | 'received_at' | 'recipients'> & { recipients: string[] };
export type NewGrant = { account_id: string; wrap: Buffer };

export type AppendOutcome =
  | { outcome: 'stored' | 'repeated'; changeId: number }
  | { outcome: 'task_exists' | 'not_found' | 'not_reader' | 'stale_head' | 'task_full' | 'grant_mismatch' | 'recipient_closed' };

/**
 * Stores an event at the end of the chain of its task, with the wrapped keys it brings.
 * Everything checked here is structure: the server does not read the body of the event.
 * The whole step is one transaction, so two events sent at the same moment end in one order.
 */
export function appendEvent(db: Db, event: NewEvent, grants: NewGrant[], mostEvents: number, now: number): AppendOutcome {
  return db.transaction((): AppendOutcome => {
    const task = db.prepare('SELECT head_seq, head_hash FROM task WHERE id = ?').get(event.task_id) as { head_seq: number; head_hash: Buffer } | undefined;
    const holders = new Set((db.prepare('SELECT account_id FROM task_grant WHERE task_id = ?').all(event.task_id) as { account_id: string }[]).map((row) => row.account_id));

    if (event.seq > 0 && !task) return { outcome: 'not_found' };
    if (event.seq > 0 && !holders.has(event.author_id)) return { outcome: 'not_reader' };

    // The same event sent again, for instance after a lost answer, is accepted once more and stored once.
    const stored = db.prepare('SELECT change_id, hash FROM task_event WHERE task_id = ? AND seq = ?').get(event.task_id, event.seq) as { change_id: number; hash: Buffer } | undefined;
    if (stored?.hash.equals(event.hash)) return { outcome: 'repeated', changeId: stored.change_id };

    if (event.seq === 0) {
      if (task) return { outcome: 'task_exists' };
      if (!event.prev.equals(Buffer.alloc(32))) return { outcome: 'stale_head' };
    } else if (task) {
      if (event.seq !== task.head_seq + 1 || !event.prev.equals(task.head_hash)) return { outcome: 'stale_head' };
      if (event.seq >= mostEvents) return { outcome: 'task_full' };
    }

    // The wrapped keys have to be exactly for the signed recipients that hold none yet, and for existing accounts.
    const needed = event.recipients.filter((id) => !holders.has(id));
    const granted = grants.map((grant) => grant.account_id);
    const known = (id: string): boolean => db.prepare('SELECT 1 FROM account WHERE id = ?').get(id) !== undefined;
    if (granted.length !== needed.length || new Set(granted).size !== granted.length) return { outcome: 'grant_mismatch' };
    if (!granted.every((id) => needed.includes(id)) || !event.recipients.every(known)) return { outcome: 'grant_mismatch' };
    // No task is given to a closed account: its device deleted the private key that would open it. Every signed recipient is
    // looked at, also one that brings no key because an earlier event, perhaps one that the clients rejected, already gave it one.
    if (event.recipients.some((id) => closingOf(db, id))) return { outcome: 'recipient_closed' };

    if (event.seq === 0) {
      db.prepare('INSERT INTO task (id, creator_id, created_at, head_seq, head_hash) VALUES (?, ?, ?, ?, ?)').run(event.task_id, event.author_id, now, 0, event.hash);
    } else {
      db.prepare('UPDATE task SET head_seq = ?, head_hash = ? WHERE id = ?').run(event.seq, event.hash, event.task_id);
    }
    const changeId = Number(
      db
        .prepare(
          `INSERT INTO task_event (task_id, seq, prev, hash, author_id, created_at, received_at, recipients, nonce, ciphertext, sig)
           VALUES (@task_id, @seq, @prev, @hash, @author_id, @created_at, @received_at, @recipients, @nonce, @ciphertext, @sig)`,
        )
        .run({ ...event, recipients: JSON.stringify(event.recipients), received_at: now }).lastInsertRowid,
    );
    for (const grant of grants) {
      db.prepare('INSERT INTO task_grant (task_id, account_id, wrap, change_id) VALUES (?, ?, ?, ?)').run(event.task_id, grant.account_id, grant.wrap, changeId);
    }
    return { outcome: 'stored', changeId };
  })();
}

/** The ids of the accounts that were given a task. */
export function accountsGiven(db: Db, taskId: string): string[] {
  const rows = db.prepare('SELECT account_id FROM task_grant WHERE task_id = ?').all(taskId) as { account_id: string }[];
  return rows.map((row) => row.account_id);
}

export type SyncedRows = { cursor: number; tasks: { taskId: string; wrap: Buffer | null; events: EventRow[] }[] };

/**
 * What is new for an account since a cursor. For a task the account was given after the cursor,
 * the wrapped key and the whole history. For a task it already had, the events after the cursor.
 */
export function changesFor(db: Db, accountId: string, cursor: number): SyncedRows {
  const newest = (db.prepare('SELECT coalesce(max(change_id), 0) AS newest FROM task_event').get() as { newest: number }).newest;
  const grants = db.prepare('SELECT task_id, wrap, change_id FROM task_grant WHERE account_id = ?').all(accountId) as { task_id: string; wrap: Buffer; change_id: number }[];
  const tasks = [];
  for (const grant of grants) {
    const isNew = grant.change_id > cursor;
    const events = db
      .prepare('SELECT * FROM task_event WHERE task_id = ? AND change_id > ? ORDER BY seq')
      .all(grant.task_id, isNew ? 0 : cursor) as EventRow[];
    if (events.length > 0) tasks.push({ taskId: grant.task_id, wrap: isNew ? grant.wrap : null, events });
  }
  return { cursor: newest, tasks };
}

export function accountsByIds(db: Db, ids: string[]): AccountRow[] {
  return ids.map((id) => accountById(db, id)).filter((row) => row !== undefined);
}

// Groups. "group" is a reserved word of SQL, so the name of the table is quoted in every statement.

export type GroupRow = {
  id: string;
  leader_id: string;
  version: number;
  /** The roster as JSON text, with every value as the leader signed it. */
  roster: string;
  roster_sig: Buffer;
};

export type GroupMember = { account_id: string; role: 'leader' | 'member' };

/** Makes the member rows of a group say what its roster says. It runs inside the transaction that stores the roster. */
function copyMembers(db: Db, groupId: string, members: GroupMember[]): void {
  db.prepare('DELETE FROM group_member WHERE group_id = ?').run(groupId);
  for (const member of members) {
    db.prepare('INSERT INTO group_member (group_id, account_id, role) VALUES (?, ?, ?)').run(groupId, member.account_id, member.role);
  }
}

/** Stores a new group, with the first version of its roster and its member rows. Returns false when a group with this id exists. */
export function insertGroup(db: Db, group: GroupRow, members: GroupMember[]): boolean {
  return db.transaction((): boolean => {
    const result = db
      .prepare('INSERT OR IGNORE INTO "group" (id, leader_id, version, roster, roster_sig) VALUES (@id, @leader_id, @version, @roster, @roster_sig)')
      .run(group);
    if (result.changes === 0) return false;
    copyMembers(db, group.id, members);
    return true;
  })();
}

/**
 * Stores the next version of the roster of a group and replaces its member rows, in one transaction.
 * Returns false, and stores nothing, unless the version is the stored one plus 1. The statement that writes
 * is also the one that compares, so of two rosters sent at the same moment for one version, one is stored.
 * The leader of a group does not change, so it is not written again.
 */
export function replaceRoster(db: Db, group: GroupRow, members: GroupMember[]): boolean {
  return db.transaction((): boolean => {
    const result = db
      .prepare('UPDATE "group" SET version = @version, roster = @roster, roster_sig = @roster_sig WHERE id = @id AND version = @version - 1')
      .run(group);
    if (result.changes === 0) return false;
    copyMembers(db, group.id, members);
    return true;
  })();
}

export function groupById(db: Db, id: string): GroupRow | undefined {
  return db.prepare('SELECT * FROM "group" WHERE id = ?').get(id) as GroupRow | undefined;
}

/** Every group, in the order in which they were created. */
export function allGroups(db: Db): GroupRow[] {
  return db.prepare('SELECT * FROM "group" ORDER BY rowid').all() as GroupRow[];
}

// The audit log. Its entries form a chain, which audit.ts builds and verifies.

export type AuditRow = {
  id: number;
  at: number;
  /** Null when the request had no valid session. */
  account_id: string | null;
  action: string;
  target: string | null;
  /** 'ok', or the error code of the refusal. */
  outcome: string;
  ip: string;
  prev_mac: Buffer;
  mac: Buffer;
};

/**
 * Stores the entry that `next` makes from the newest one. Reading the newest entry and writing the one after it
 * is one transaction, which holds the write lock from its start, so no two entries continue from the same one.
 */
export function appendAuditEntry(db: Db, next: (newest: AuditRow | undefined) => AuditRow): void {
  db.transaction(() => {
    const newest = db.prepare('SELECT * FROM audit_entry ORDER BY id DESC LIMIT 1').get() as AuditRow | undefined;
    db.prepare(
      `INSERT INTO audit_entry (id, at, account_id, action, target, outcome, ip, prev_mac, mac)
       VALUES (@id, @at, @account_id, @action, @target, @outcome, @ip, @prev_mac, @mac)`,
    ).run(next(newest));
  }).immediate();
}

/** Every audit entry, from the first. */
export function auditEntries(db: Db): AuditRow[] {
  return db.prepare('SELECT * FROM audit_entry ORDER BY id').all() as AuditRow[];
}