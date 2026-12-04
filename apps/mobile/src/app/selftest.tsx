// The self-test screen. It answers, on the device itself, the questions that tests on a laptop
// cannot: does the cryptography give the published answers here, is the random generator the
// secure one, does the device keep a key across a restart, and does it reach the server.
// It says in words what each check is for and what it does, for a reader who meets the subject here.

import { randomBytes, runSelfTest, toB64u } from '@cq/protocol';
import type { SelfTestResult } from '@cq/protocol';
import { useEffect, useRef, useState } from 'react';
import type { ComponentRef } from 'react';
import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { errorText, t } from '@/i18n/strings';
import type { StringKey } from '@/i18n/strings';
import { forgetAccounts, useForgetState } from '@/lib/closing';
import type { OpenAccount } from '@/lib/closing';
import { apiUrl, socketUrl } from '@/lib/config';
import { formatTime } from '@/lib/format';
import { useSession } from '@/lib/session';
import type { OpenSession } from '@/lib/session';
import { useTasks } from '@/lib/tasks';
import { getSecret, setSecret } from '@/platform/keystore';
import { Radius, Spacing, Type, useTheme } from '@/theme';

type Outcome = 'pass' | 'fail' | 'wait';
/** A check of the cryptography also says what its building block is for (`purpose`) and what the check does (`test`). */
type Row = { label: string; outcome?: Outcome; detail: string; purpose?: string; test?: string };

/** The name under which the screen keeps a value, to see whether it survives a restart. */
const KEPT_VALUE = 'cq.selftest.kept';
const SOCKET_HAS_TO_STAY_OPEN_S = 300;

function deviceRows(): Row[] {
  const scope = globalThis as { HermesInternal?: unknown; crypto?: { subtle?: unknown } };
  return [
    // On Android the version is the API level. Level 37, Android 17, asks for the local network permission.
    { label: t('selftest.device.platform'), detail: Platform.OS === 'android' ? `Android, API ${Platform.Version}` : Platform.OS },
    { label: t('selftest.device.engine'), detail: scope.HermesInternal ? 'Hermes' : 'JavaScriptCore / V8' },
    { label: t('selftest.device.webcrypto'), detail: t(scope.crypto?.subtle ? 'selftest.device.present' : 'selftest.device.absent') },
    { label: t('selftest.device.server'), detail: apiUrl() },
  ];
}

function cryptoRow(result: SelfTestResult): Row {
  return {
    label: t(`selftest.check.${result.id}` as StringKey),
    outcome: result.ok ? 'pass' : 'fail',
    detail: `${result.detail} (${result.ms} ms)`,
    purpose: t(`selftest.check.${result.id}.purpose` as StringKey),
    test: t(`selftest.check.${result.id}.test` as StringKey),
  };
}

async function storageRows(): Promise<Row[]> {
  const kept = await getSecret(KEPT_VALUE);
  const value = `${toB64u(randomBytes(16))}.${Date.now()}`;
  await setSecret(KEPT_VALUE, value);
  const same = (await getSecret(KEPT_VALUE)) === value;
  const keptAt = kept ? formatTime(Number(kept.split('.')[1])) : '';
  return [
    {
      label: t('selftest.storage.roundTrip'),
      outcome: same ? 'pass' : 'fail',
      detail: t(same ? 'selftest.storage.roundTrip.detail' : 'selftest.storage.roundTrip.wrong'),
    },
    {
      label: t('selftest.storage.kept'),
      outcome: kept ? 'pass' : 'wait',
      detail: kept ? t('selftest.storage.kept.detail', { time: keptAt }) : t('selftest.storage.kept.none'),
    },
  ];
}

async function healthRow(): Promise<Row> {
  const label = t('selftest.network.health');
  const start = Date.now();
  try {
    const response = await fetch(`${apiUrl()}/health`);
    const body = (await response.json()) as { status?: string };
    if (!response.ok || body.status !== 'ok') return { label, outcome: 'fail', detail: `HTTP ${response.status}` };
    return { label, outcome: 'pass', detail: t('selftest.network.health.detail', { ms: Date.now() - start }) };
  } catch (error) {
    return { label, outcome: 'fail', detail: error instanceof Error ? error.message : String(error) };
  }
}

function failed(error: unknown): Row[] {
  return [{ label: '', outcome: 'fail', detail: error instanceof Error ? error.message : String(error) }];
}

type SocketState = { phase: 'connecting' | 'open' | 'closed'; seconds: number; refused?: boolean };

/** The close code of the server for a socket whose session it does not accept. */
const NO_SESSION = 4401;

function socketRow(state: SocketState): Row {
  const label = t('selftest.network.socket');
  // The network is fine here: the server answered, and what it refused is the session.
  if (state.refused) return { label, outcome: 'fail', detail: t('selftest.network.socket.refused') };
  if (state.phase === 'connecting') return { label, outcome: 'wait', detail: t('selftest.network.socket.connecting') };
  if (state.phase === 'open') {
    const outcome = state.seconds >= SOCKET_HAS_TO_STAY_OPEN_S ? 'pass' : 'wait';
    return { label, outcome, detail: t('selftest.network.socket.open', { seconds: state.seconds }) };
  }
  if (state.seconds === 0) return { label, outcome: 'fail', detail: t('selftest.network.socket.never') };
  const outcome = state.seconds >= SOCKET_HAS_TO_STAY_OPEN_S ? 'pass' : 'fail';
  return { label, outcome, detail: t('selftest.network.socket.closed', { seconds: state.seconds }) };
}

/**
 * For the demo, where the database of the server is emptied and the cast is registered again: the button that
 * makes the device forget its accounts. It deletes no account that is still open on the server. `open` is the
 * logged-in account, the only one it can close.
 */
function ForgetButton({ open }: { open: OpenAccount | null }) {
  const { running } = useForgetState();
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      {confirming && <Banner kind="warning" text={t('selftest.forget.what')} />}
      <Button
        kind="danger"
        loading={running}
        label={t(confirming ? 'selftest.forget.confirm' : 'selftest.forget')}
        onPress={() => {
          if (!confirming) return setConfirming(true);
          setConfirming(false);
          void forgetAccounts(open);
        }}
      />
    </>
  );
}

/** The button under an open session: the tasks of the account are at hand, and a closing asks them first. */
function ForgetButtonOfAccount({ session }: { session: OpenSession }) {
  const { refresh } = useTasks();
  const { endSession } = useSession();
  return <ForgetButton open={{ session, refresh, endSession }} />;
}

export default function SelfTestScreen() {
  const theme = useTheme();
  const { session } = useSession();
  const token = session?.token;
  const { report } = useForgetState();
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const [run, setRun] = useState(0);
  const [crypto, setCrypto] = useState<Row[] | null>(null);
  const [storage, setStorage] = useState<Row[] | null>(null);
  const [health, setHealth] = useState<Row | null>(null);
  const [socket, setSocket] = useState<SocketState>({ phase: 'connecting', seconds: 0 });

  useEffect(() => {
    let current = true;
    setCrypto(null);
    setStorage(null);
    setHealth(null);
    runSelfTest().then((results) => current && setCrypto(results.map(cryptoRow)), (error) => current && setCrypto(failed(error)));
    storageRows().then((rows) => current && setStorage(rows), (error) => current && setStorage(failed(error)));
    healthRow().then((row) => current && setHealth(row));
    return () => {
      current = false;
    };
  }, [run]);

  useEffect(() => {
    // The server closes a channel that does not authenticate within 5 seconds, so the check needs a session.
    if (!token) return;
    setSocket({ phase: 'connecting', seconds: 0 });
    let openedAt = 0;
    const connection = new WebSocket(socketUrl());
    const tick = setInterval(() => {
      if (openedAt) setSocket({ phase: 'open', seconds: Math.round((Date.now() - openedAt) / 1000) });
    }, 1000);
    connection.onopen = () => {
      openedAt = Date.now();
      connection.send(JSON.stringify({ type: 'auth', token }));
      setSocket({ phase: 'open', seconds: 0 });
    };
    connection.onclose = (event) => {
      clearInterval(tick);
      setSocket({ phase: 'closed', seconds: openedAt ? Math.round((Date.now() - openedAt) / 1000) : 0, refused: event.code === NO_SESSION });
    };
    return () => {
      clearInterval(tick);
      connection.onclose = null;
      connection.close();
    };
  }, [run, token]);

  // The report stands at the top, and the button that asks for it at the bottom. The top is also where
  // the screen opens when it is created again, which happens when the run closed the logged-in account.
  useEffect(() => {
    if (report) scroll.current?.scrollTo({ y: 0 });
  }, [report]);

  const socketCheck: Row = token
    ? socketRow(socket)
    : { label: t('selftest.network.socket'), outcome: 'wait', detail: t('selftest.network.socket.needsSession') };
  const waiting: Row[] = [{ label: '', outcome: 'wait', detail: '' }];
  const sections: { title: string; notes: string[]; rows: Row[] }[] = [
    { title: t('selftest.section.device'), notes: [t('selftest.section.device.note')], rows: deviceRows() },
    { title: t('selftest.section.crypto'), notes: [t('selftest.section.crypto.how'), t('selftest.section.crypto.why')], rows: crypto ?? waiting },
    { title: t('selftest.section.storage'), notes: [t('selftest.section.storage.note')], rows: storage ?? waiting },
    {
      title: t('selftest.section.network'),
      notes: [t('selftest.section.network.note')],
      rows: [health ?? { label: t('selftest.network.health'), outcome: 'wait', detail: '' }, socketCheck],
    },
  ];
  const anyFailed = sections.some((section) => section.rows.some((row) => row.outcome === 'fail'));

  const outcomeColors = {
    pass: { text: theme.onSuccessContainer, background: theme.successContainer },
    fail: { text: theme.onErrorContainer, background: theme.errorContainer },
    wait: { text: theme.onWarningContainer, background: theme.warningContainer },
  };
  const card = [styles.card, { backgroundColor: theme.surface, borderColor: theme.outlineVariant }];

  return (
    <ScrollView ref={scroll} contentContainerStyle={styles.screen}>
      <Text style={[Type.body, { color: anyFailed ? theme.error : theme.text }]}>
        {t(anyFailed ? 'selftest.summary.fail' : 'selftest.summary.pass')}
      </Text>

      {report !== null && (
        <View accessibilityRole="alert" style={card}>
          <Text style={[Type.label, { color: theme.textSecondary }]}>{t('selftest.forget.report')}</Text>
          {report.length === 0 && <Text style={[Type.small, { color: theme.text }]}>{t('selftest.forget.none')}</Text>}
          {report.map(({ account, what, code }) => (
            <View key={account.id} style={styles.row}>
              <Text style={[Type.body, { color: theme.text }]}>
                {account.displayName} (@{account.username})
              </Text>
              <Text style={[Type.small, { color: theme.textSecondary }]}>{t(`selftest.forget.${what}`, { reason: errorText(code ?? 'unknown') })}</Text>
            </View>
          ))}
        </View>
      )}

      {sections.map((section) => (
        <View key={section.title} style={card}>
          <Text style={[Type.label, { color: theme.textSecondary }]}>{section.title}</Text>
          {section.notes.map((note) => (
            <Text key={note} style={[Type.small, { color: theme.text }]}>
              {note}
            </Text>
          ))}
          {section.rows.map((row, index) => (
            // A row that explains its check is long, so a line parts it from the row above.
            <View key={`${row.label}-${index}`} style={[styles.row, row.purpose !== undefined && [styles.explained, { borderColor: theme.outlineVariant }]]}>
              <View style={styles.rowHead}>
                <Text style={[Type.body, styles.rowLabel, { color: theme.text }]}>{row.label}</Text>
                {row.outcome && (
                  <Text
                    style={[
                      Type.caption,
                      styles.outcome,
                      { color: outcomeColors[row.outcome].text, backgroundColor: outcomeColors[row.outcome].background },
                    ]}>
                    {t(`selftest.${row.outcome}`)}
                  </Text>
                )}
              </View>
              {row.purpose !== undefined && <Text style={[Type.small, { color: theme.text }]}>{row.purpose}</Text>}
              {row.test !== undefined && (
                <Text style={[Type.small, { color: theme.textSecondary }]}>
                  <Text style={Type.label}>{t('selftest.check.test')}</Text> {row.test}
                </Text>
              )}
              {row.detail !== '' && (
                <Text selectable style={[Type.mono, { color: theme.textSecondary }]}>
                  {row.detail}
                </Text>
              )}
            </View>
          ))}
        </View>
      ))}

      <Button label={t('selftest.runAgain')} onPress={() => setRun(run + 1)} />

      {session ? <ForgetButtonOfAccount session={session} /> : <ForgetButton open={null} />}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { padding: Spacing.four, gap: Spacing.four },
  card: { borderWidth: 1, borderRadius: Radius.card, padding: Spacing.four, gap: Spacing.three },
  row: { gap: Spacing.one },
  explained: { borderTopWidth: 1, paddingTop: Spacing.three },
  rowHead: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.two },
  rowLabel: { flex: 1 },
  outcome: { borderRadius: Radius.label, paddingHorizontal: Spacing.two, paddingVertical: Spacing.half, overflow: 'hidden' },
});
