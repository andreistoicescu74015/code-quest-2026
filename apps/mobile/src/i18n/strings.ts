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

  'home.people': 'Oameni',
  'home.profile': 'Profil',

  'tasks.title': 'Task-uri',
  'tasks.empty': 'Nu participi încă la niciun task.',
  'tasks.new': 'Task nou',
  'tasks.unreachable': 'Serverul nu a răspuns. Se afișează ce era deja încărcat.',
  'tasks.reload': 'Reîncarcă',

  'status.created': 'Nealocat',
  'status.assigned': 'Alocat',
  'status.damaged': 'Deteriorat',
  'status.overdue': 'Termen depășit',
  'status.rejected': 'Respins',

  'task.title': 'Task',
  'task.deadline': 'Termen: {time}',
  'task.createdBy': 'Creat de {name}, {time}',
  'task.you': 'tu',
  'task.description': 'Descriere',
  'task.noDescription': 'Fără descriere.',
  'task.notFound': 'Task-ul nu a fost găsit pe acest dispozitiv.',
  'task.damaged.whole': 'Acest task nu poate fi citit: primul lui eveniment nu trece verificarea ({reason}).',
  'task.damaged.from': 'Istoricul acestui task nu mai trece verificarea de la poziția {seq} ({reason}). Se afișează starea de dinainte.',
  'task.history': 'Istoric',
  'task.history.create': '{name} a creat task-ul',
  'task.history.assign': '{name} a alocat task-ul către {target}',
  'task.history.delegate': '{name} a delegat task-ul către {target}',
  'task.history.verified': 'semnătură verificată',
  'task.history.rejected': 'Respins: {reason}.',
  'task.head': 'Istoric verificat până la poziția {seq}, amprenta {hash}.',
  'task.heldBy': 'Acum la: {names}',
  'task.delegations': 'Delegări: {used} din {most}',
  'task.assign': 'Alocă task-ul',
  'task.delegate': 'Deleagă task-ul',
  'task.limitReached': 'Task-ul nu mai poate fi delegat: limita de {most} delegări a fost atinsă.',

  'handover.title': 'Predă task-ul',
  'handover.info.assign': 'Prima alocare, făcută de creator, nu consumă nicio delegare.',
  'handover.info.delegate': 'Delegări folosite: {used} din {most}. Predarea aceasta consumă una.',
  'handover.search': 'Caută contul care primește task-ul',
  'handover.already': 'participă deja',
  'handover.chosen': 'ales',
  'handover.confirm': '{name} va primi task-ul și va putea citi tot istoricul lui.',
  'handover.submit.assign': 'Alocă către {name}',
  'handover.submit.delegate': 'Deleagă către {name}',

  'damage.wrong_task': 'evenimentul e al altui task',
  'damage.wrong_position': 'poziție greșită',
  'damage.broken_chain': 'lanțul de evenimente e rupt',
  'damage.unknown_author': 'autor ale cărui chei nu se pot verifica',
  'damage.bad_signature': 'semnătură nevalidă',
  'damage.unreadable': 'nu se poate decripta',

  'rejection.not_the_first_event': 'un task se creează o singură dată',
  'rejection.wrong_recipients': 'cheia a fost dată altor conturi decât ținta predării',
  'rejection.not_a_participant': 'autorul nu participă la task',
  'rejection.no_recipients': 'predarea nu are niciun destinatar',
  'rejection.already_participant': 'destinatarul participă deja la task',
  'rejection.limit_reached': 'limita de 3 delegări a fost atinsă',

  'newTask.title': 'Task nou',
  'newTask.name': 'Titlu',
  'newTask.description': 'Descriere',
  'newTask.deadline': 'Termen',
  'newTask.deadline.help': 'Zi.lună.an oră:minut, de exemplu 12.12.2026 17:00.',
  'newTask.today': 'Azi, 18:00',
  'newTask.tomorrow': 'Mâine, 12:00',
  'newTask.inThreeDays': 'Peste 3 zile',
  'newTask.inAWeek': 'Peste o săptămână',
  'newTask.encrypted': 'Titlul, descrierea și termenul se criptează pe acest dispozitiv înainte să plece. Serverul nu le poate citi.',
  'newTask.submit': 'Creează task-ul',

  'error.title.empty': 'Scrie un titlu.',
  'error.deadline.format': 'Termenul nu are forma cerută.',
  'error.deadline.past': 'Termenul e în trecut.',
  'error.stale_head': 'Task-ul s-a tot schimbat între timp. Încearcă din nou.',
  'error.task_damaged': 'Istoricul task-ului nu trece verificarea, deci nu se scrie nimic în el.',
  'error.not_found': 'Task-ul nu a fost găsit.',
  'error.rule': 'Predarea nu e permisă: {reason}.',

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

  'home.people': 'People',
  'home.profile': 'Profile',

  'tasks.title': 'Tasks',
  'tasks.empty': 'You do not take part in any task yet.',
  'tasks.new': 'New task',
  'tasks.unreachable': 'The server did not answer. What was already loaded is shown.',
  'tasks.reload': 'Reload',

  'status.created': 'Not assigned',
  'status.assigned': 'Assigned',
  'status.damaged': 'Damaged',
  'status.overdue': 'Past its deadline',
  'status.rejected': 'Rejected',

  'task.title': 'Task',
  'task.deadline': 'Deadline: {time}',
  'task.createdBy': 'Created by {name}, {time}',
  'task.you': 'you',
  'task.description': 'Description',
  'task.noDescription': 'No description.',
  'task.notFound': 'The task was not found on this device.',
  'task.damaged.whole': 'This task cannot be read: its first event fails verification ({reason}).',
  'task.damaged.from': 'The history of this task fails verification from position {seq} ({reason}). The state before it is shown.',
  'task.history': 'History',
  'task.history.create': '{name} created the task',
  'task.history.assign': '{name} assigned the task to {target}',
  'task.history.delegate': '{name} delegated the task to {target}',
  'task.history.verified': 'signature verified',
  'task.history.rejected': 'Rejected: {reason}.',
  'task.head': 'History verified up to position {seq}, fingerprint {hash}.',
  'task.heldBy': 'Now with: {names}',
  'task.delegations': 'Delegations: {used} of {most}',
  'task.assign': 'Assign the task',
  'task.delegate': 'Delegate the task',
  'task.limitReached': 'The task cannot be delegated any more: the limit of {most} delegations is reached.',

  'handover.title': 'Hand the task over',
  'handover.info.assign': 'The first assignment, made by the creator, uses no delegation.',
  'handover.info.delegate': 'Delegations used: {used} of {most}. This hand-over uses one.',
  'handover.search': 'Find the account that receives the task',
  'handover.already': 'already takes part',
  'handover.chosen': 'chosen',
  'handover.confirm': '{name} will receive the task and will be able to read its whole history.',
  'handover.submit.assign': 'Assign to {name}',
  'handover.submit.delegate': 'Delegate to {name}',

  'damage.wrong_task': 'the event belongs to another task',
  'damage.wrong_position': 'wrong position',
  'damage.broken_chain': 'the chain of events is broken',
  'damage.unknown_author': 'an author whose keys cannot be verified',
  'damage.bad_signature': 'invalid signature',
  'damage.unreadable': 'it cannot be decrypted',

  'rejection.not_the_first_event': 'a task is created only once',
  'rejection.wrong_recipients': 'the key was given to accounts other than the target of the hand-over',
  'rejection.not_a_participant': 'the author does not take part in the task',
  'rejection.no_recipients': 'the hand-over has no recipient',
  'rejection.already_participant': 'the recipient already takes part in the task',
  'rejection.limit_reached': 'the limit of 3 delegations is reached',

  'newTask.title': 'New task',
  'newTask.name': 'Title',
  'newTask.description': 'Description',
  'newTask.deadline': 'Deadline',
  'newTask.deadline.help': 'Day.month.year hour:minute, for example 12.12.2026 17:00.',
  'newTask.today': 'Today, 18:00',
  'newTask.tomorrow': 'Tomorrow, 12:00',
  'newTask.inThreeDays': 'In 3 days',
  'newTask.inAWeek': 'In a week',
  'newTask.encrypted': 'The title, the description and the deadline are encrypted on this device before they leave. The server cannot read them.',
  'newTask.submit': 'Create the task',

  'error.title.empty': 'Write a title.',
  'error.deadline.format': 'The deadline does not have the required form.',
  'error.deadline.past': 'The deadline is in the past.',
  'error.stale_head': 'The task kept changing in the meantime. Try again.',
  'error.task_damaged': 'The history of the task fails verification, so nothing is written to it.',
  'error.not_found': 'The task was not found.',
  'error.rule': 'The hand-over is not allowed: {reason}.',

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

/**
 * The text for the error code of a failed call, or a general one when the code has no text of its own.
 * A code of the form `rule.<rejection>` names the rule of a task that forbade the action.
 */
export function errorText(code: string): string {
  if (code.startsWith('rule.')) {
    const reason = `rejection.${code.slice('rule.'.length)}`;
    return t('error.rule', { reason: t(reason in ro ? (reason as StringKey) : 'error.unknown') });
  }
  const key = `error.${code}`;
  return t(key in ro ? (key as StringKey) : 'error.unknown');
}
