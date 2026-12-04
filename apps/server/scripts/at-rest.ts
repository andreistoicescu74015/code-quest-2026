// The database at rest, for the demo: what someone holds after copying the disk of the server.
// Run from apps/server, with the passphrase of the database in CQ_DB_PASSPHRASE. The demo is made with the server
// stopped. The script works while the server runs too, and then says that the database is open.
//
//   node scripts/at-rest.ts          copy the files of the database and try to read the copy
//   node scripts/at-rest.ts <text>   look for this text in the copy as well, for instance a name that the audience chooses
//
// The files of the server are read once, to be copied to a temporary folder. Every step after that is done to the copy,
// which is deleted at the end. The exit code is 0 only when every step ends as it should for an encrypted database.

import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import Database from 'better-sqlite3-multiple-ciphers';

import { databaseKey, masterKey } from '../src/db.ts';

const [extra] = process.argv.slice(2);
const passphrase = process.env.CQ_DB_PASSPHRASE;
if (!passphrase) throw new Error('Set CQ_DB_PASSPHRASE to the passphrase of the database.');
const dataDir = process.env.CQ_DATA_DIR ?? 'data';
if (!existsSync(join(dataDir, 'server.db'))) throw new Error(`The folder "${dataDir}" holds no database.`);

/** What the data folder of the server can hold. The two write-ahead files are there while a database is open, and after a stop that did not close it. */
const FILES = [
  ['server.db', 'the database'],
  ['server.db-wal', 'its write-ahead file, with the pages written last'],
  ['server.db-shm', 'the index of the write-ahead file'],
  ['server.salt', 'random bytes that are mixed into the key, not a secret'],
];

/** The 16 bytes that every SQLite file starts with when it is not encrypted. */
const PLAIN_HEADER = Buffer.from('SQLite format 3\0', 'latin1');

/**
 * A text shorter than this is not looked for alone. The bytes of an encrypted file look random, and among random bytes
 * 3 given ones turn up by chance once in about 16 million places: for a megabyte, in one run out of 16.
 * With 4 bytes it is one run out of about 4000.
 */
const SHORTEST = 4;

const isShort = (text: string): boolean => Buffer.byteLength(text) < SHORTEST;
const spaced = (bytes: Buffer): string => bytes.toString('hex').replace(/(..)(?!$)/g, '$1 ');
const counted = (bytes: number): string => bytes.toLocaleString('en-US');

/** A text as the bytes of each encoding that SQLite can store it in. */
const encodings = (text: string): Buffer[] => [Buffer.from(text, 'utf8'), Buffer.from(text, 'utf16le'), Buffer.from(text, 'utf16le').swap16()];

const folder = mkdtempSync(join(tmpdir(), 'cq-at-rest-'));
const copy = join(folder, 'server.db');

/**
 * Opens the copy with a key, or with none, and reads the list of its tables. The library does not report a wrong key
 * when the key is set. It shows at this first read.
 * The connection is read-only, so that every attempt, the failed ones included, finds the copy as it was taken:
 * a connection that may write folds the write-ahead file into the database when it closes, with or without the key.
 */
function open(key?: Buffer): Database.Database {
  const db = new Database(copy, { readonly: true });
  try {
    if (key) db.pragma(`key='raw:${key.toString('hex')}'`);
    db.prepare('SELECT count(*) FROM sqlite_master').get();
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

/** The error of the library when the copy does not open with this key, or null when it opens. */
function refusal(key?: Buffer): string | null {
  try {
    open(key).close();
    return null;
  } catch (error) {
    if (!(error instanceof Database.SqliteError)) throw error;
    return `${error.code}, "${error.message}"`;
  }
}

/** Plays the steps and prints them. Returns true when each one ended as it should for an encrypted database. */
const show = (): boolean => {
  let asItShould = true;
  const conclude = (holds: boolean, expected: string, otherwise: string): void => {
    console.log(holds ? `   As expected: ${expected}` : `   NOT as expected: ${otherwise}`);
    asItShould &&= holds;
  };

  console.log('The database at rest: what someone holds after copying the disk of the server.');

  console.log('\n1. The copy');
  console.log(`   Taken from the folder "${dataDir}" to a temporary folder. Every step below is done to the copy.`);
  const taken = FILES.filter(([name]) => existsSync(join(dataDir, name))).map(([name, what]) => ({ name, what, bytes: readFileSync(join(dataDir, name)) }));
  for (const { name, what, bytes } of taken) {
    writeFileSync(join(folder, name), bytes);
    console.log(`     ${name.padEnd(14)}${counted(bytes.length).padStart(12)} bytes   ${what}`);
  }
  if (taken.some(({ name }) => name === 'server.db-wal')) {
    console.log('   server.db-wal is there: the server holds the database open, or it was stopped without closing it.');
    console.log('   The demo is made with the server stopped with Ctrl+C, which folds that file into server.db.');
  }

  console.log('\n2. The first bytes of the copy');
  const start = taken[0].bytes.subarray(0, PLAIN_HEADER.length);
  console.log('   Every SQLite file that is not encrypted starts with the same 16 bytes, the text "SQLite format 3":');
  console.log(`     ${spaced(PLAIN_HEADER)}`);
  console.log('   The copy of server.db starts with:');
  console.log(`     ${spaced(start)}`);
  conclude(!start.equals(PLAIN_HEADER), 'these are not the bytes of a plain SQLite file.', 'the copy starts like a plain SQLite file.');

  console.log('\n3. Opening the copy without the passphrase');
  console.log('   The pages of the file are encrypted with ChaCha20-Poly1305, under a key of 256 bits. The key is not on the disk:');
  console.log('   the server derives it, with scrypt, from server.salt and from the passphrase that is typed when it starts,');
  console.log('   and holds it in memory only.');
  const withoutKey = refusal();
  // As close to the right passphrase as a guess can come: one character more.
  const withWrongKey = refusal(databaseKey(masterKey(folder, `${passphrase}x`)));
  console.log(`     with no key:              ${withoutKey ?? 'the copy opens'}`);
  console.log(`     with a wrong passphrase:  ${withWrongKey ?? 'the copy opens'}`);
  conclude(withoutKey !== null && withWrongKey !== null, 'the library refuses both. Without the key it finds no database in these bytes.', 'the copy opens without the passphrase.');

  console.log('\n4. Opening the copy with the passphrase');
  let db: Database.Database;
  try {
    db = open(databaseKey(masterKey(folder, passphrase)));
  } catch (error) {
    if (!(error instanceof Database.SqliteError)) throw error;
    console.log(`   NOT as expected: the copy does not open with the passphrase in CQ_DB_PASSPHRASE: ${error.code}, "${error.message}"`);
    console.log('   Set the passphrase that the server is started with: without the opened copy there are no names to look for.');
    return false;
  }
  const count = (table: string): number => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
  console.log('   The same bytes, opened with the key that comes from CQ_DB_PASSPHRASE, are the database of the server:');
  console.log(`     accounts ${count('account')}, sessions ${count('session')}, groups ${count('"group"')}, events ${count('task_event')}, audit entries ${count('audit_entry')}`);
  const accounts = db.prepare('SELECT username, display_name FROM account ORDER BY created_at').all() as { username: string; display_name: string }[];
  db.close();

  console.log('\n5. Looking for the names in the bytes of the copy');
  if (accounts.length === 0) {
    console.log('   The database holds no account yet, so there is no name to look for and this step would show nothing.');
    console.log('   Register an account and run this again.');
    return false;
  }
  const names = [...new Set(accounts.flatMap((account) => [account.username, account.display_name]))];
  // A name too short to be looked for alone is looked for as a row of the table holds it: the user name, and right after it the display name.
  const texts = new Set(accounts.flatMap(({ username, display_name }) => [username, display_name].map((name) => (isShort(name) ? username + display_name : name))));
  console.log(`   User names and display names that the opened copy lists: ${names.length}`);
  console.log(`     ${names.slice(0, 8).join(', ')}${names.length > 8 ? `, and ${names.length - 8} more` : ''}`);
  console.log(`   Each was looked for in the ${counted(taken.reduce((sum, { bytes }) => sum + bytes.length, 0))} bytes taken in step 1, written as UTF-8 and as UTF-16.`);
  const short = names.filter(isShort);
  if (short.length > 0) {
    console.log(`   Shorter than ${SHORTEST} bytes: ${short.join(', ')}. That few bytes turn up by chance among random ones, so such a name`);
    console.log('   was looked for as its row would hold it, the user name and the display name one after the other.');
  }
  if (extra !== undefined) {
    const given = `   "${extra}", the text given on the command line,`;
    if (names.includes(extra)) console.log(`${given} is one of these names.`);
    else if (isShort(extra)) console.log(`${given} is not one of these names, and is too short to be looked for alone.`);
    else {
      texts.add(extra);
      console.log(`${given} is not one of these names. It was looked for as well.`);
    }
  }
  const found = [...texts].flatMap((text) => taken.filter(({ bytes }) => encodings(text).some((written) => bytes.includes(written))).map(({ name }) => `"${text}" in ${name}`));
  conclude(found.length === 0, 'none of them is there.', `the copy holds ${found.join(', ')}.`);

  console.log(asItShould ? '\nEvery step ended as expected.' : '\nNot every step ended as expected: see the lines that say NOT.');
  return asItShould;
};

try {
  process.exitCode = show() ? 0 : 1;
} finally {
  rmSync(folder, { recursive: true, force: true });
  console.log('The copy was deleted.');
}
