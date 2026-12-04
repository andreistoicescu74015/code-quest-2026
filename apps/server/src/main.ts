// Starts the server: asks for the passphrase, opens the encrypted database, listens.

import { readFileSync } from 'node:fs';

import { buildApp } from './app.ts';
import { auditKey, databaseKey, masterKey, openDatabase } from './db.ts';

// The certificate chain and its private key, as PEM files. With both the server speaks HTTPS, with neither plain HTTP.
const certFile = process.env.CQ_TLS_CERT;
const keyFile = process.env.CQ_TLS_KEY;
const port = Number(process.env.CQ_PORT ?? (certFile ? 3443 : 3000));
const dataDir = process.env.CQ_DATA_DIR ?? 'data';
// The origins that the browser client is served from, separated by commas. Unset, the server uses the list in app.ts.
const webOrigins = process.env.CQ_WEB_ORIGINS?.split(',').map((origin) => origin.trim()).filter(Boolean);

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
  // One setting without the other is a mistake in the configuration, and a server that was meant to speak TLS must not come up without it.
  if (!certFile !== !keyFile) throw new Error('CQ_TLS_CERT and CQ_TLS_KEY go together: set both to serve HTTPS, or neither to serve plain HTTP.');
  const tls = certFile && keyFile ? { cert: readFileSync(certFile), key: readFileSync(keyFile) } : undefined;

  const passphrase = await readPassphrase();
  if (passphrase.length < 12) throw new Error('The database passphrase needs at least 12 characters.');

  const master = masterKey(dataDir, passphrase);
  const db = openDatabase(dataDir, databaseKey(master));
  const app = await buildApp(db, auditKey(master), { log: true, tls, webOrigins });

  const stop = async (): Promise<void> => {
    await app.close();
    db.close(); // also folds the write-ahead log back into the database file
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  await app.listen({ host: '0.0.0.0', port });
  console.log(tls ? `Listening on https://0.0.0.0:${port}, with TLS 1.3 and nothing below it.` : `Listening on http://0.0.0.0:${port}, without TLS.`);
} catch (error) {
  // A wrong passphrase, a busy port or a certificate file that cannot be read ends here, with one line instead of a stack trace.
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
