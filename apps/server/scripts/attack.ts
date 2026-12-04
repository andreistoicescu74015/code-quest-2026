// Attacks for the demo, carried out by someone who controls the server and its database.
// Each one shows a defence of the clients. Run from apps/server, with the passphrase of the
// database in CQ_DB_PASSPHRASE:
//
//   node scripts/attack.ts swap-key <username>     replace the encryption key of an account with the attacker's
//   node scripts/attack.ts restore-key <username>  put the real key back

import { newBoxKeyPair } from '@cq/protocol';

import { accountByUsername, databaseKey, masterKey, openDatabase } from '../src/db.ts';
import type { Db } from '../src/db.ts';

const [command, username] = process.argv.slice(2);
const passphrase = process.env.CQ_DB_PASSPHRASE;
if (!passphrase) throw new Error('Set CQ_DB_PASSPHRASE to the passphrase of the database.');
const dataDir = process.env.CQ_DATA_DIR ?? 'data';
const db = openDatabase(dataDir, databaseKey(masterKey(dataDir, passphrase)));

function account(database: Db, name: string | undefined) {
  const found = name && accountByUsername(database, name);
  if (!found) throw new Error(`There is no account named "${name}".`);
  return found;
}

if (command === 'swap-key') {
  // The attacker wants the next task key that is wrapped for this account to be wrapped for a key of their own.
  const victim = account(db, username);
  const mine = newBoxKeyPair();
  db.prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)').run(`attack.box_pub.${victim.id}`, victim.box_pub.toString('hex'));
  db.prepare('UPDATE account SET box_pub = ? WHERE id = ?').run(Buffer.from(mine.publicKey), victim.id);
  console.log(`The encryption key of ${victim.username} is now the attacker's.`);
  console.log('A client that asks for this account receives a key bundle whose signature no longer verifies, and refuses it.');
} else if (command === 'restore-key') {
  const victim = account(db, username);
  const saved = db.prepare('SELECT value FROM meta WHERE key = ?').get(`attack.box_pub.${victim.id}`) as { value: string } | undefined;
  if (!saved) throw new Error('No key was swapped for this account.');
  db.prepare('UPDATE account SET box_pub = ? WHERE id = ?').run(Buffer.from(saved.value, 'hex'), victim.id);
  db.prepare('DELETE FROM meta WHERE key = ?').run(`attack.box_pub.${victim.id}`);
  console.log(`The encryption key of ${victim.username} is the real one again.`);
} else {
  console.log('Usage: node scripts/attack.ts swap-key <username> | restore-key <username>');
  process.exitCode = 1;
}

db.close();
