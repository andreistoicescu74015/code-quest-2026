// The audit log of the server, read and verified by its operator. Run from apps/server, with the passphrase
// of the database in CQ_DB_PASSPHRASE. The server can be running.
//
//   node scripts/audit.ts                              print the entries, one on each line
//   node scripts/audit.ts verify                       check the chain from the first entry to the last
//   node scripts/audit.ts verify <entries> <last mac>  the same, and check that the log still holds the last entry of an earlier verify
//
// An intact chain says that no entry was edited and that none is missing before the last one. It does not say that
// the last entries are still there: a log cut at its end verifies, and the server continues it with its next entry.
// Note the number of entries and the last mac that verify prints somewhere else, and give them to the next verify.

import { verifyChain } from '../src/audit.ts';
import { accountById, auditEntries, auditKey, databaseKey, masterKey, openDatabase } from '../src/db.ts';

const [command, notedEntries, notedMac] = process.argv.slice(2);
const passphrase = process.env.CQ_DB_PASSPHRASE;
if (!passphrase) throw new Error('Set CQ_DB_PASSPHRASE to the passphrase of the database.');
const dataDir = process.env.CQ_DATA_DIR ?? 'data';
const master = masterKey(dataDir, passphrase);
const db = openDatabase(dataDir, databaseKey(master));
const entries = auditEntries(db);

const REASONS = {
  changed: 'its fields are not the ones its mac was computed over. The entry was edited.',
  missing: 'it does not continue the entry in front of it. An entry before it is missing, or the mac of the entry in front of it was replaced.',
  cut: 'the log does not hold it as it was noted. The end of the log was removed after the note, or the log was started again.',
};
// A pair that is not a count and a mac of 32 bytes is refused, so that a mistyped one is never taken for a check that passed.
const notedIsUsable = notedEntries === undefined || (/^[0-9]+$/.test(notedEntries) && /^[0-9a-f]{64}$/.test(notedMac ?? ''));

if (command === undefined) {
  for (const entry of entries) {
    const username = (entry.account_id && accountById(db, entry.account_id)?.username) || '-';
    console.log(
      [String(entry.id).padStart(4), new Date(entry.at).toISOString(), entry.action.padEnd(13), entry.outcome.padEnd(17), username.padEnd(16), (entry.target ?? '-').padEnd(22), entry.ip].join('  '),
    );
  }
} else if (command === 'verify' && notedIsUsable) {
  const noted = notedEntries === undefined ? undefined : { entries: Number(notedEntries), lastMac: Buffer.from(notedMac, 'hex') };
  const check = verifyChain(auditKey(master), entries, noted);
  if (check.intact) {
    console.log(`The chain is intact: ${check.entries} entries, last mac ${check.lastMac.toString('hex')}`);
    if (noted?.entries) console.log(`Entry ${noted.entries} is the entry that was noted.`);
  } else {
    for (const { id, reason } of check.broken) console.log(`Entry ${id} does not verify: ${REASONS[reason]}`);
    // The count and the last mac are printed here too: an edited entry stays, and the next verify needs a pair all the same.
    console.log(`The log does not verify: ${check.entries} entries, last mac ${check.lastMac.toString('hex')}`);
    process.exitCode = 1;
  }
} else {
  console.log('Usage: node scripts/audit.ts [verify [<entries> <last mac>]]');
  process.exitCode = 1;
}

db.close();
