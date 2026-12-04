import { membersOf } from '@cq/protocol';
import { useRouter } from 'expo-router';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { Button } from '@/components/Button';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { t } from '@/i18n/strings';
import { refusalText, useGroups } from '@/lib/groups';
import { withSession } from '@/lib/session';
import { Spacing, Type, useTheme } from '@/theme';

// Every group of the server whose roster verifies, and in words every roster that this device refused.
export default withSession(function GroupsScreen({ session }) {
  const theme = useTheme();
  const router = useRouter();
  const myId = session.account.id;
  const { groups, error, reload } = useGroups(session);

  return (
    <Screen padded={false}>
      <View style={{ padding: Spacing.four, gap: Spacing.three }}>
        <Button label={t('groups.new')} onPress={() => router.push('/groups/new')} />
        {error !== null && <Banner kind="error" text={error} />}
        {groups?.groups.filter((group) => group.fault).map((group) => <Banner key={group.signed.roster.groupId} kind="error" text={refusalText(group, groups)} />)}
        {groups?.groups.length === 0 && <Text style={[Type.small, { color: theme.textSecondary }]}>{t('groups.empty')}</Text>}
      </View>
      {groups?.groups
        .filter((group) => !group.fault)
        .map(({ signed: { roster } }) => (
          <ListRow
            key={roster.groupId}
            title={roster.name}
            subtitle={t('groups.row', { leader: groups.accounts[roster.leader]?.displayName ?? roster.leader.slice(0, 8), count: roster.members.length })}
            note={roster.leader === myId ? t('groups.leading') : membersOf(roster).includes(myId) ? t('groups.member') : undefined}
            onPress={() => router.push(`/groups/${roster.groupId}`)}
          />
        ))}
      <View style={{ padding: Spacing.four }}>
        <Button label={t('groups.reload')} onPress={() => void reload()} kind="text" />
      </View>
    </Screen>
  );
});
