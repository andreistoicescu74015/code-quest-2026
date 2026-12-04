// Every text the interface shows, in Romanian and in English.
// A screen asks for a text by its key and never holds one of its own.

const ro = {
  'app.name': 'Code Quest 2026',

  'kind.person': 'persoană',
  'kind.agent': 'agent',

  'login.title': 'Intră în cont',
  'login.username': 'Nume de utilizator',
  'login.password': 'Parolă',
  'login.submit': 'Intră',
  'login.toRegister': 'Creează un cont nou',
  'login.onThisDevice': 'Conturi create pe acest dispozitiv',
  'login.noneOnThisDevice': 'Pe acest dispozitiv nu a fost creat încă niciun cont.',
  'login.selfTest': 'Verifică dispozitivul',

  'register.title': 'Cont nou',
  'register.displayName': 'Nume afișat',
  'register.username.help': 'Între 3 și 32 de caractere: litere mici, cifre, punct, liniuță, liniuță de subliniere.',
  'register.password.help': 'Cel puțin 8 caractere.',
  'register.keysNote': 'Cheile contului se generează acum, pe acest dispozitiv, și rămân aici. Contul poate fi folosit doar de pe acest dispozitiv.',
  'register.submit': 'Creează contul',
  'register.toLogin': 'Am deja un cont',

  'error.username.format': 'Numele de utilizator nu respectă forma cerută.',
  'error.displayName.empty': 'Scrie numele care se afișează celorlalți.',
  'error.password.short': 'Parola are mai puțin de 8 caractere.',
  'error.network': 'Serverul nu poate fi contactat. Verifică rețeaua și încearcă din nou.',
  'error.bad_credentials': 'Numele de utilizator, parola sau dispozitivul nu se potrivesc.',
  'error.username_taken': 'Numele de utilizator e luat. Alege altul.',
  'error.no_keys_on_device': 'Acest dispozitiv nu are cheile contului. Un cont poate fi folosit doar de pe dispozitivul pe care a fost creat.',
  'error.bad_answer': 'Serverul a răspuns cu date care nu trec verificarea. Nu au fost folosite.',
  'error.unauthorized': 'Sesiunea s-a încheiat. Intră din nou în cont.',
  'error.unknown': 'Cererea nu a reușit. Încearcă din nou.',

  'home.greeting': 'Salut, {name}',
  'home.people': 'Oameni',
  'home.people.sub': 'Caută conturi și compară amprente',
  'home.profile': 'Profil',
  'home.profile.sub': 'Amprenta ta și ieșirea din cont',
  'home.selfTest': 'Autotest',
  'home.selfTest.sub': 'Verifică dacă dispozitivul poate rula aplicația',

  'people.title': 'Oameni',
  'people.search': 'Caută după nume',
  'people.empty': 'Niciun cont nu se potrivește.',
  'people.rejected': 'Serverul a trimis conturi ale căror chei nu trec verificarea: {count}. Au fost ignorate.',
  'people.you': 'tu',

  'person.title': 'Cont',
  'person.username': 'Nume de utilizator',
  'person.kind': 'Fel',
  'person.fingerprint': 'Amprenta cheii',
  'person.fingerprint.help': 'Comparați aceste opt grupuri cu cele de pe dispozitivul celuilalt. Dacă sunt aceleași, nimeni nu s-a pus între voi.',
  'person.invalid': 'Cheile acestui cont nu trec verificarea. Contul nu poate primi task-uri de pe acest dispozitiv.',

  'profile.title': 'Profil',
  'profile.keysNote': 'Cheile private ale contului sunt doar pe acest dispozitiv.',
  'profile.logout': 'Ieși din cont',

  'selftest.title': 'Autotest',
  'selftest.pass': 'Trece',
  'selftest.fail': 'Pică',
  'selftest.wait': 'În curs',
  'selftest.runAgain': 'Rulează din nou',
  'selftest.summary.pass': 'Toate verificările încheiate au trecut.',
  'selftest.summary.fail': 'Cel puțin o verificare a picat. Nu se generează chei pe acest dispozitiv până nu trec toate.',
  'selftest.forget': 'Șterge conturile de pe acest dispozitiv',
  'selftest.forget.confirm': 'Apasă din nou: cheile se pierd definitiv',
  'selftest.forget.done': 'Conturile și cheile lor au fost șterse de pe acest dispozitiv.',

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

  'kind.person': 'person',
  'kind.agent': 'agent',

  'login.title': 'Log in',
  'login.username': 'User name',
  'login.password': 'Password',
  'login.submit': 'Log in',
  'login.toRegister': 'Create a new account',
  'login.onThisDevice': 'Accounts created on this device',
  'login.noneOnThisDevice': 'No account has been created on this device yet.',
  'login.selfTest': 'Check the device',

  'register.title': 'New account',
  'register.displayName': 'Display name',
  'register.username.help': 'Between 3 and 32 characters: lower-case letters, digits, dot, hyphen, underscore.',
  'register.password.help': 'At least 8 characters.',
  'register.keysNote': 'The keys of the account are generated now, on this device, and stay here. The account can be used only from this device.',
  'register.submit': 'Create the account',
  'register.toLogin': 'I already have an account',

  'error.username.format': 'The user name does not have the required form.',
  'error.displayName.empty': 'Write the name that others will see.',
  'error.password.short': 'The password has fewer than 8 characters.',
  'error.network': 'The server cannot be reached. Check the network and try again.',
  'error.bad_credentials': 'The user name, the password or the device does not match.',
  'error.username_taken': 'The user name is taken. Choose another.',
  'error.no_keys_on_device': 'This device does not hold the keys of the account. An account can be used only from the device it was created on.',
  'error.bad_answer': 'The server answered with data that fails verification. It was not used.',
  'error.unauthorized': 'The session has ended. Log in again.',
  'error.unknown': 'The request did not succeed. Try again.',

  'home.greeting': 'Hello, {name}',
  'home.people': 'People',
  'home.people.sub': 'Find accounts and compare fingerprints',
  'home.profile': 'Profile',
  'home.profile.sub': 'Your fingerprint and logging out',
  'home.selfTest': 'Self-test',
  'home.selfTest.sub': 'Check that the device can run the application',

  'people.title': 'People',
  'people.search': 'Search by name',
  'people.empty': 'No account matches.',
  'people.rejected': 'The server sent accounts whose keys fail verification: {count}. They were ignored.',
  'people.you': 'you',

  'person.title': 'Account',
  'person.username': 'User name',
  'person.kind': 'Kind',
  'person.fingerprint': 'Key fingerprint',
  'person.fingerprint.help': 'Compare these eight groups with the ones on the other person\'s device. If they are the same, nobody stands between you.',
  'person.invalid': 'The keys of this account fail verification. The account cannot receive tasks from this device.',

  'profile.title': 'Profile',
  'profile.keysNote': 'The private keys of the account are only on this device.',
  'profile.logout': 'Log out',

  'selftest.title': 'Self-test',
  'selftest.pass': 'Passes',
  'selftest.fail': 'Fails',
  'selftest.wait': 'Running',
  'selftest.runAgain': 'Run again',
  'selftest.summary.pass': 'Every finished check passed.',
  'selftest.summary.fail': 'At least one check failed. No keys are made on this device until all of them pass.',
  'selftest.forget': 'Delete the accounts on this device',
  'selftest.forget.confirm': 'Press again: the keys are lost for good',
  'selftest.forget.done': 'The accounts and their keys were deleted from this device.',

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

/** The text for the error code of a failed call, or a general one when the code has no text of its own. */
export function errorText(code: string): string {
  const key = `error.${code}`;
  return t(key in ro ? (key as StringKey) : 'error.unknown');
}
