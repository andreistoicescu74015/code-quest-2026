// Starts the server: asks for the passphrase, opens the encrypted database, listens.

import { buildApp } from './app.ts';
import { auditKey, databaseKey, masterKey, openDatabase } from './db.ts';

const port = Number(process.env.CQ_PORT ?? 3000);
const dataDir = process.env.CQ_DATA_DIR ?? 'data';

/** Reads a line from the terminal without showing it. */
function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const input = process.stdin;
    let answer = '';
    process.stdout.write(question);
    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');
    const onData = (chunk: string): void => {
      for (const char of chunk) {
        if (char === '\r' || char === '\n') {
          input.setRawMode(false);
          input.pause();
          input.off('data', onData);
          process.stdout.write('\n');
          return resolve(answer);
        }
        if (char === '\u0003') process.exit(130); // Ctrl+C
        if (char === '\u007f' || char === '\b') answer = answer.slice(0, -1);
        else answer += char;
      }
    };
    input.on('data', onData);
  });
}

async function readPassphrase(): Promise<string> {
  if (process.env.CQ_DB_PASSPHRASE) return process.env.CQ_DB_PASSPHRASE;
  if (process.stdin.isTTY) return askHidden('Database passphrase: ');
  throw new Error('Set CQ_DB_PASSPHRASE, or start the server from a terminal to type the passphrase.');
}

try {
  const passphrase = await readPassphrase();
  if (passphrase.length < 12) throw new Error('The database passphrase needs at least 12 characters.');

  const master = masterKey(dataDir, passphrase);
  const db = openDatabase(dataDir, databaseKey(master));
  const app = await buildApp(db, auditKey(master));

  const stop = async (): Promise<void> => {
    await app.close();
    db.close(); // also folds the write-ahead log back into the database file
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  await app.listen({ host: '0.0.0.0', port });
} catch (error) {
  // A wrong passphrase or a busy port ends here, with one line instead of a stack trace.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
