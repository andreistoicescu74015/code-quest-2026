// Every text the interface shows, in Romanian and in English.
// A screen asks for a text by its key and never holds one of its own.

const ro = {
  'app.name': 'Code Quest 2026',

  'home.body': 'Aplicația e în construcție. Autotestul verifică dacă dispozitivul acesta poate rula criptografia, păstra chei și ajunge la server.',
  'home.openSelfTest': 'Deschide autotestul',

  'selftest.title': 'Autotest',
  'selftest.pass': 'Trece',
  'selftest.fail': 'Pică',
  'selftest.wait': 'În curs',
  'selftest.runAgain': 'Rulează din nou',
  'selftest.summary.pass': 'Toate verificările încheiate au trecut.',
  'selftest.summary.fail': 'Cel puțin o verificare a picat. Nu se generează chei pe acest dispozitiv până nu trec toate.',

  'selftest.section.device': 'Dispozitiv',
  'selftest.section.crypto': 'Criptografie',
  'selftest.section.storage': 'Păstrarea cheilor',
  'selftest.section.network': 'Rețea',

  'selftest.device.platform': 'Platformă',
  'selftest.device.engine': 'Motor JavaScript',
  'selftest.device.webcrypto': 'WebCrypto',
  'selftest.device.server': 'Server',
  'selftest.device.present': 'prezent',
  'selftest.device.absent': 'absent',

  'selftest.check.encoding': 'Codificări',
  'selftest.check.sha256': 'SHA-256',
  'selftest.check.x25519': 'X25519',
  'selftest.check.ed25519': 'Ed25519',
  'selftest.check.hkdf': 'HKDF-SHA256',
  'selftest.check.aes-gcm': 'AES-256-GCM',
  'selftest.check.hpke': 'HPKE',
  'selftest.check.random': 'Generatorul de numere aleatoare',
  'selftest.check.keys': 'Chei noi, semnătură, împachetarea unei chei',

  'selftest.storage.roundTrip': 'Scriere și citire',
  'selftest.storage.roundTrip.detail': 'Valoarea citită e cea scrisă.',
  'selftest.storage.roundTrip.wrong': 'Valoarea citită diferă de cea scrisă.',
  'selftest.storage.kept': 'Valoare păstrată de la o rulare anterioară',
  'selftest.storage.kept.detail': 'Scrisă la {time}.',
  'selftest.storage.kept.none': 'Nu există încă. Reîncarcă aplicația, apoi închide și redeschide Expo Go, și uită-te din nou aici.',

  'selftest.network.health': 'Serverul răspunde',
  'selftest.network.health.detail': 'Răspuns în {ms} ms.',
  'selftest.network.socket': 'Canalul în timp real rămâne deschis 5 minute',
  'selftest.network.socket.connecting': 'Se conectează.',
  'selftest.network.socket.open': 'Deschis de {seconds} s.',
  'selftest.network.socket.closed': 'S-a închis după {seconds} s.',
  'selftest.network.socket.never': 'Nu s-a putut deschide.',
};

type Key = keyof typeof ro;

const en: Record<Key, string> = {
  'app.name': 'Code Quest 2026',

  'home.body': 'The application is being built. The self-test checks that this device can run the cryptography, keep keys and reach the server.',
  'home.openSelfTest': 'Open the self-test',

  'selftest.title': 'Self-test',
  'selftest.pass': 'Passes',
  'selftest.fail': 'Fails',
  'selftest.wait': 'Running',
  'selftest.runAgain': 'Run again',
  'selftest.summary.pass': 'Every finished check passed.',
  'selftest.summary.fail': 'At least one check failed. No keys are made on this device until all of them pass.',

  'selftest.section.device': 'Device',
  'selftest.section.crypto': 'Cryptography',
  'selftest.section.storage': 'Keeping keys',
  'selftest.section.network': 'Network',

  'selftest.device.platform': 'Platform',
  'selftest.device.engine': 'JavaScript engine',
  'selftest.device.webcrypto': 'WebCrypto',
  'selftest.device.server': 'Server',
  'selftest.device.present': 'present',
  'selftest.device.absent': 'absent',

  'selftest.check.encoding': 'Encodings',
  'selftest.check.sha256': 'SHA-256',
  'selftest.check.x25519': 'X25519',
  'selftest.check.ed25519': 'Ed25519',
  'selftest.check.hkdf': 'HKDF-SHA256',
  'selftest.check.aes-gcm': 'AES-256-GCM',
  'selftest.check.hpke': 'HPKE',
  'selftest.check.random': 'The random generator',
  'selftest.check.keys': 'New keys, a signature, wrapping a key',

  'selftest.storage.roundTrip': 'Write and read',
  'selftest.storage.roundTrip.detail': 'The value read is the value written.',
  'selftest.storage.roundTrip.wrong': 'The value read differs from the value written.',
  'selftest.storage.kept': 'A value kept from an earlier run',
  'selftest.storage.kept.detail': 'Written at {time}.',
  'selftest.storage.kept.none': 'None yet. Reload the application, then close and reopen Expo Go, and look here again.',

  'selftest.network.health': 'The server answers',
  'selftest.network.health.detail': 'Answer in {ms} ms.',
  'selftest.network.socket': 'The real-time channel stays open for 5 minutes',
  'selftest.network.socket.connecting': 'Connecting.',
  'selftest.network.socket.open': 'Open for {seconds} s.',
  'selftest.network.socket.closed': 'It closed after {seconds} s.',
  'selftest.network.socket.never': 'It could not be opened.',
};

const tables = { ro, en };

export type Language = keyof typeof tables;
export type StringKey = Key;

let language: Language = 'ro';

export function setLanguage(next: Language): void {
  language = next;
}

/** The text for a key in the current language, with each {name} replaced by its value. */
export function t(key: StringKey, values: Record<string, string | number> = {}): string {
  return tables[language][key].replace(/\{(\w+)\}/g, (whole, name: string) => (name in values ? String(values[name]) : whole));
}
