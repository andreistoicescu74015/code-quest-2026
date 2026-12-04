// Attacks for the demo, carried out by someone who controls the server and its database.
// Each one shows a defence of the clients. Run from apps/server, with the passphrase of the
// database in CQ_DB_PASSPHRASE. The server can be running.
//
//   node scripts/attack.ts swap-key <username>     replace the encryption key of an account with the attacker's
//   node scripts/attack.ts restore-key <username>  put the real key back
//   node scripts/attack.ts read-tasks              print everything the database holds about tasks
//   node scripts/attack.ts flip-byte               change one byte of the newest stored event
//   node scripts/attack.ts restore-byte            put the byte back
//   node scripts/attack.ts forge-event             append an event to the newest task in the name of its creator
//   node scripts/attack.ts remove-forged           remove that event
//   node scripts/attack.ts edit-audit              turn the newest refused login in the audit log into a successful one
//   node scripts/attack.ts restore-audit           put the entry back

import { eventHash, fromB64u, newBoxKeyPair, newSigningKeyPair, randomBytes, sealEvent, toB64u } from '@cq/protocol';

import { accountById, accountByUsername, databaseKey, masterKey, openDatabase } from '../src/db.ts';
import type { Db, EventRow } from '../src/db.ts';

const [command, argument] = process.argv.slice(2);
const passphrase = process.env.CQ_DB_PASSPHRASE;
if (!passphrase) throw new Error('Set CQ_DB_PASSPHRASE to the passphrase of the database.');
const dataDir = process.env.CQ_DATA_DIR ?? 'data';
const db = openDatabase(dataDir, databaseKey(masterKey(dataDir, passphrase)));

function account(database: Db, name: string | undefined) {
  const found = name && accountByUsername(database, name);
  if (!found) throw new Error(`There is no account named "${name}".`);
  return found;
}

const nameOf = (id: string): string => accountById(db, id)?.username ?? id;
const note = (key: string): string | undefined => (db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined)?.value;
const keep = (key: string, value: string): void => void db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, value);
const drop = (key: string): void => void db.prepare('DELETE FROM meta WHERE key = ?').run(key);

function newestEvent(): EventRow {
  const row = db.prepare('SELECT * FROM task_event ORDER BY change_id DESC LIMIT 1').get() as EventRow | undefined;
  if (!row) throw new Error('The database holds no task yet.');
  return row;
}

const commands: Record<string, () => void | Promise<void>> = {
  'swap-key': async () => {
    // The attacker wants the next task key that is wrapped for this account to be wrapped for a key of their own.
    const victim = account(db, argument);
    const mine = await newBoxKeyPair();
    db.prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)').run(`attack.box_pub.${victim.id}`, victim.box_pub.toString('hex'));
    db.prepare('UPDATE account SET box_pub = ? WHERE id = ?').run(Buffer.from(mine.publicKey), victim.id);
    console.log(`The encryption key of ${victim.username} is now the attacker's.`);
    console.log('A client that asks for this account receives a key bundle whose signature no longer verifies, and refuses it.');
  },

  'restore-key': () => {
    const victim = account(db, argument);
    const saved = note(`attack.box_pub.${victim.id}`);
    if (!saved) throw new Error('No key was swapped for this account.');
    db.prepare('UPDATE account SET box_pub = ? WHERE id = ?').run(Buffer.from(saved, 'hex'), victim.id);
    drop(`attack.box_pub.${victim.id}`);
    console.log(`The encryption key of ${victim.username} is the real one again.`);
  },

  'read-tasks': () => {
    // With the database open and decrypted, this is all there is to read about tasks.
    const rows = db.prepare('SELECT * FROM task_event ORDER BY change_id').all() as EventRow[];
    for (const row of rows) {
      const recipients = (JSON.parse(row.recipients) as string[]).map(nameOf).join(', ') || 'nobody';
      console.log(`task ${row.task_id}  event ${row.seq}  written by ${nameOf(row.author_id)}  gives the task to: ${recipients}`);
      console.log(`  body, ${row.ciphertext.length} bytes: ${row.ciphertext.subarray(0, 40).toString('hex')}...`);
    }
    console.log(`${rows.length} events. The titles, the descriptions and the deadlines are inside the bodies, which no key on the server opens.`);

    // The key that opens a body is here too, once for each account that was given the task, and wrapped for that account.
    const grants = db.prepare('SELECT task_id, account_id, wrap FROM task_grant ORDER BY change_id').all() as { task_id: string; account_id: string; wrap: Buffer }[];
    for (const grant of grants.slice(0, 3)) {
      console.log(`task ${grant.task_id}  key wrapped for ${nameOf(grant.account_id)}, ${grant.wrap.length} bytes: ${grant.wrap.subarray(0, 40).toString('hex')}...`);
    }
    console.log(
      `${grants.length} wrapped keys, the first 3 shown. To open one, an attacker has to break both halves of what it starts with: ` +
        'an ML-KEM-768 ciphertext of 1088 bytes and an X25519 public key of 32. A quantum computer would break the second, not the first.',
    );
  },

  'flip-byte': () => {
    const event = newestEvent();
    if (note('attack.flipped')) throw new Error('A byte is already flipped. Run restore-byte first.');
    keep('attack.flipped', `${event.change_id}:${event.ciphertext.toString('hex')}`);
    const changed = Buffer.from(event.ciphertext);
    changed[0] ^= 1;
    db.prepare('UPDATE task_event SET ciphertext = ? WHERE change_id = ?').run(changed, event.change_id);
    console.log(`One byte of event ${event.seq} of task ${event.task_id} was changed.`);
    console.log('A client that reads this task finds that the signature of the event no longer verifies, and marks the task as damaged.');
  },

  'restore-byte': () => {
    const saved = note('attack.flipped');
    if (!saved) throw new Error('No byte was flipped.');
    const [changeId, hex] = saved.split(':');
    db.prepare('UPDATE task_event SET ciphertext = ? WHERE change_id = ?').run(Buffer.from(hex, 'hex'), Number(changeId));
    drop('attack.flipped');
    console.log('The stored event is as its author wrote it again.');
  },

  'forge-event': () => {
    // The attacker continues the chain correctly and names the creator as the author,
    // but has neither the signing key of the creator nor the key of the task.
    const last = newestEvent();
    if (note('attack.forged')) throw new Error('A forged event is already stored. Run remove-forged first.');
    const task = db.prepare('SELECT * FROM task WHERE id = ?').get(last.task_id) as { id: string; creator_id: string; head_seq: number; head_hash: Buffer };
    const forged = sealEvent(
      { taskId: task.id, seq: task.head_seq + 1, prev: toB64u(task.head_hash), author: task.creator_id, createdAt: Date.now(), recipients: [] },
      { type: 'create', title: 'Transfer urgent', description: 'Trimite parola contului.', deadline: Date.now() },
      randomBytes(32),
      newSigningKeyPair().secretKey,
    );
    const hash = Buffer.from(fromB64u(eventHash(forged)));
    const inserted = db
      .prepare(
        `INSERT INTO task_event (task_id, seq, prev, hash, author_id, created_at, received_at, recipients, nonce, ciphertext, sig)
         VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)`,
      )
      .run(task.id, forged.seq, task.head_hash, hash, task.creator_id, forged.createdAt, Date.now(), Buffer.from(fromB64u(forged.nonce)), Buffer.from(fromB64u(forged.ciphertext)), Buffer.from(fromB64u(forged.sig)));
    keep('attack.forged', `${inserted.lastInsertRowid}:${task.id}:${task.head_seq}:${task.head_hash.toString('hex')}`);
    db.prepare('UPDATE task SET head_seq = ?, head_hash = ? WHERE id = ?').run(forged.seq, hash, task.id);
    console.log(`An event was added to task ${task.id} in the name of ${nameOf(task.creator_id)}.`);
    console.log('A client that reads this task finds that the event is not signed by its author, shows the state before it and marks the task as damaged.');
  },

  'remove-forged': () => {
    const saved = note('attack.forged');
    if (!saved) throw new Error('No forged event is stored.');
    const [changeId, taskId, headSeq, headHash] = saved.split(':');
    db.prepare('DELETE FROM task_event WHERE change_id = ?').run(Number(changeId));
    db.prepare('UPDATE task SET head_seq = ?, head_hash = ? WHERE id = ?').run(Number(headSeq), Buffer.from(headHash, 'hex'), taskId);
    drop('attack.forged');
    console.log('The forged event was removed.');
  },

  'edit-audit': () => {
    // The attacker has the database but not the key of the audit log, so the entry is changed and its mac stays as it was.
    if (note('attack.audit')) throw new Error('An audit entry is already edited. Run restore-audit first.');
    const entry = (db.prepare("SELECT id, outcome FROM audit_entry WHERE action = 'auth.login' AND outcome <> 'ok' ORDER BY id DESC LIMIT 1").get() ??
      db.prepare('SELECT id, outcome FROM audit_entry ORDER BY id DESC LIMIT 1').get()) as { id: number; outcome: string } | undefined;
    if (!entry) throw new Error('The audit log holds no entry yet.');
    // Without a refused login to hide, the newest entry is the one edited. If it was accepted, it is made to look refused.
    const forged = entry.outcome === 'ok' ? 'unauthorized' : 'ok';
    keep('attack.audit', `${entry.id}:${entry.outcome}`);
    db.prepare('UPDATE audit_entry SET outcome = ? WHERE id = ?').run(forged, entry.id);
    console.log(`Entry ${entry.id} of the audit log now says "${forged}" where it said "${entry.outcome}".`);
    console.log('The verification, node scripts/audit.ts verify, finds that the entry no longer matches its mac, and names it.');
  },

  'restore-audit': () => {
    const saved = note('attack.audit');
    if (!saved) throw new Error('No audit entry was edited.');
    const [id, outcome] = saved.split(':');
    db.prepare('UPDATE audit_entry SET outcome = ? WHERE id = ?').run(outcome, Number(id));
    drop('attack.audit');
    console.log(`Entry ${id} of the audit log is as the server wrote it again.`);
  },
};

const run = command ? commands[command] : undefined;
if (run) await run();
else {
  console.log(`Usage: node scripts/attack.ts <${Object.keys(commands).join(' | ')}> [username]`);
  process.exitCode = 1;
}

db.close();
