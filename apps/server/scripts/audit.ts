// The audit log of the server, read and verified by its operator. Run from apps/server, with the passphrase
// of the database in CQ_DB_PASSPHRASE. The server can be running.
//
//   node scripts/audit.ts          print the entries, one on each line
//   node scripts/audit.ts verify   check the chain from the first entry
//
// An intact chain says that no entry was edited and that none is missing before the last one. The number of entries
// and the last mac that verify prints are worth noting somewhere else: they are what shows a log that was cut short.

import { verifyChain } from '../src/audit.ts';
import { accountById, auditEntries, auditKey, databaseKey, masterKey, openDatabase } from '../src/db.ts';

const [command] = process.argv.slice(2);
const passphrase = process.env.CQ_DB_PASSPHRASE;
if (!passphrase) throw new Error('Set CQ_DB_PASSPHRASE to the passphrase of the database.');
const dataDir = process.env.CQ_DATA_DIR ?? 'data';
const master = masterKey(dataDir, passphrase);
const db = openDatabase(dataDir, databaseKey(master));
const entries = auditEntries(db);

const REASONS = {
  changed: 'its fields are not the ones its mac was computed over. The entry was edited.',
  missing: 'it does not continue the entry in front of it. An entry before it is missing.',
};

if (command === undefined) {
  for (const entry of entries) {
    const username = (entry.account_id && accountById(db, entry.account_id)?.username) || '-';
    console.log(
      [String(entry.id).padStart(4), new Date(entry.at).toISOString(), entry.action.padEnd(13), entry.outcome.padEnd(17), username.padEnd(16), (entry.target ?? '-').padEnd(22), entry.ip].join('  '),
    );
  }
} else if (command === 'verify') {
  const check = verifyChain(auditKey(master), entries);
  if (check.intact) {
    console.log(`The chain is intact: ${check.entries} entries, last mac ${check.lastMac.toString('hex')}`);
  } else {
    console.log(`Entry ${check.id} does not verify: ${REASONS[check.reason]}`);
    process.exitCode = 1;
  }
} else {
  console.log('Usage: node scripts/audit.ts [verify]');
  process.exitCode = 1;
}

db.close();
