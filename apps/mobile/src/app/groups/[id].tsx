import { membersOf } from '@cq/protocol';
import type { Account } from '@cq/protocol';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { errorText, t } from '@/i18n/strings';
import { ApiFailure } from '@/lib/api';
import { canReceive, useAccountSearch } from '@/lib/directory';
import { refusalText, replaceRoster, useGroups } from '@/lib/groups';
import { withSession } from '@/lib/session';
import { Spacing, Type, useTheme } from '@/theme';

// A group: its name, its leader, the version of its roster and its members. Its leader adds and removes members here.
export default withSession(function GroupScreen({ session }) {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const myId = session.account.id;
  const { groups, error: readError, reload } = useGroups(session);
  // The member that the leader pressed, to remove, or the account that the leader found, to add.
  const [leaving, setLeaving] = useState<string | null>(null);
  const [joining, setJoining] = useState<Account | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { found } = useAccountSearch(session, search);

  const group = groups?.groups.find((candidate) => candidate.signed.roster.groupId === id);
  if (!groups || !group) {
    return (
      <Screen>
        {readError !== null && <Banner kind="error" text={readError} />}
        {groups !== null && <Banner kind="warning" text={t('group.notFound')} />}
      </Screen>
    );
  }
  if (group.fault) {
    return (
      <Screen>
        <Banner kind="error" text={refusalText(group, groups)} />
      </Screen>
    );
  }

  const { roster } = group.signed;
  const leading = roster.leader === myId;
  const nameOf = (accountId: string): string => groups.accounts[accountId]?.displayName ?? accountId.slice(0, 8);
  const others = membersOf(roster).filter((member) => member !== roster.leader);

  /** Signs and sends the next version of the roster, with these members beside the leader. */
  const change = async (members: string[]) => {
    setBusy(true);
    setError(null);
    try {
      await replaceRoster(session, roster, members);
      setLeaving(null);
      setJoining(null);
      setSearch('');
    } catch (failure) {
      // `stale_version`: the server holds another roster than the one shown here. The text says so, and the groups are read again below.
      setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown'));
    }
    await reload();
    setBusy(false);
  };

  return (
    <Screen padded={false}>
      <View style={{ padding: Spacing.four, gap: Spacing.three }}>
        <Text style={[Type.title, { color: theme.text }]}>{roster.name}</Text>
        <Text style={[Type.small, { color: theme.textSecondary }]}>{t('group.leader', { name: nameOf(roster.leader) })}</Text>
        <Text style={[Type.small, { color: theme.textSecondary }]}>{t('group.version', { version: roster.version })}</Text>
        {membersOf(roster).some((member) => groups.accounts[member]?.closed) && <Banner kind="warning" text={t('group.closedMember')} />}
        {(error ?? readError) !== null && <Banner kind="error" text={error ?? readError ?? ''} />}
        <Text style={[Type.label, { color: theme.textSecondary }]}>{t('group.members')}</Text>
      </View>
      {roster.members.map(([member, role]) => (
        <ListRow
          key={member}
          title={member === myId ? `${nameOf(member)} (${t('people.you')})` : nameOf(member)}
          subtitle={groups.accounts[member]?.closed ? t('group.member.closed') : undefined}
          note={t(`group.role.${role}`)}
          onPress={leading && role !== 'leader' ? () => setLeaving(member) : undefined}
        />
      ))}

      {leading && leaving !== null && (
        <View style={{ padding: Spacing.four, gap: Spacing.three }}>
          <Text style={[Type.body, { color: theme.text }]}>{t('group.remove.info', { name: nameOf(leaving) })}</Text>
          <Button
            label={t('group.remove.submit', { name: nameOf(leaving) })}
            onPress={() => void change(others.filter((member) => member !== leaving))}
            kind="danger"
            loading={busy}
          />
        </View>
      )}

      {leading && (
        <>
          <View style={{ padding: Spacing.four, gap: Spacing.three }}>
            <TextField label={t('group.add.search')} value={search} onChangeText={setSearch} plain />
          </View>
          {/* Nothing is listed before the leader types: the list would be the whole directory. */}
          {search.trim() !== '' &&
            found?.map((one) => {
              const member = membersOf(roster).includes(one.account.id);
              return (
                <ListRow
                  key={one.account.id}
                  title={one.account.displayName}
                  subtitle={`@${one.account.username}, ${t(`kind.${one.account.kind}`)}`}
                  note={member ? t('group.add.already') : one.closed ? t('group.member.closed') : undefined}
                  onPress={!member && canReceive(one) ? () => setJoining(one.account) : undefined}
                />
              );
            })}
          {joining !== null && (
            <View style={{ padding: Spacing.four, gap: Spacing.three }}>
              <Button label={t('group.add.submit', { name: joining.displayName })} onPress={() => void change([...others, joining.id])} loading={busy} />
            </View>
          )}
        </>
      )}
    </Screen>
  );
});
