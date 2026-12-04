import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Banner } from '@/components/Banner';
import { ListRow } from '@/components/ListRow';
import { Screen } from '@/components/Screen';
import { TextField } from '@/components/TextField';
import { t } from '@/i18n/strings';
import { useAccountSearch } from '@/lib/directory';
import { withSession } from '@/lib/session';
import { Spacing, Type, useTheme } from '@/theme';

export default withSession(function PeopleScreen({ session }) {
  const theme = useTheme();
  const router = useRouter();
  const me = session.account;
  const [search, setSearch] = useState('');
  const { found, rejected, error } = useAccountSearch(session, search);

  return (
    <Screen padded={false}>
      <View style={{ padding: Spacing.four, gap: Spacing.three }}>
        <TextField label={t('people.search')} value={search} onChangeText={setSearch} plain />
        {error !== null && <Banner kind="error" text={error} />}
        {rejected > 0 && <Banner kind="warning" text={t('people.rejected', { count: rejected })} />}
        {found?.length === 0 && <Text style={[Type.small, { color: theme.textSecondary }]}>{t('people.empty')}</Text>}
      </View>
      {found?.map((entry) => {
        const { account } = entry;
        // A closed account, or one the server now shows under a user name this device knows for another account, is marked here.
        const note = entry.nameChanged ? t('directory.nameChanged') : entry.closed ? t('directory.closed') : t(`kind.${account.kind}`);
        return (
          <ListRow
            key={account.id}
            title={account.id === me.id ? `${account.displayName} (${t('people.you')})` : account.displayName}
            subtitle={`@${account.username}`}
            note={note}
            onPress={() => router.push(`/person/${account.id}`)}
          />
        );
      })}
    </Screen>
  );
});
