import type { Account } from '@cq/protocol';
import { useRouter } from 'expo-router';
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
import { createGroup } from '@/lib/groups';
import { withSession } from '@/lib/session';
import { Spacing, Type, useTheme } from '@/theme';

// A new group: its name, and its members chosen from the directory. The account that creates it is its leader.
export default withSession(function NewGroupScreen({ session }) {
  const theme = useTheme();
  const router = useRouter();
  const me = session.account;
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const [members, setMembers] = useState<Account[]>([]);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { found, error: searchError } = useAccountSearch(session, search);

  const submit = async () => {
    if (name.trim() === '') return setNameError(t('error.groupName.empty'));
    setBusy(true);
    setError(null);
    try {
      const groupId = await createGroup(session, name, members.map((member) => member.id));
      // The new group takes the place of the form, so that going back leads to the list of groups.
      router.replace(`/groups/${groupId}`);
    } catch (failure) {
      setError(errorText(failure instanceof ApiFailure ? failure.code : 'unknown'));
      setBusy(false);
    }
  };

  return (
    <Screen padded={false}>
      <View style={{ padding: Spacing.four, gap: Spacing.three }}>
        <Banner kind="info" text={t('newGroup.info')} />
        <TextField
          label={t('newGroup.name')}
          value={name}
          onChangeText={(text) => {
            setName(text);
            setNameError(undefined);
          }}
          error={nameError}
        />
        <Text style={[Type.label, { color: theme.textSecondary }]}>{t('group.members')}</Text>
      </View>
      <ListRow title={`${me.displayName} (${t('people.you')})`} subtitle={`@${me.username}`} note={t('group.role.leader')} />
      {members.map((member) => (
        <ListRow
          key={member.id}
          title={member.displayName}
          subtitle={`@${member.username}`}
          note={t('newGroup.remove')}
          onPress={() => setMembers(members.filter((held) => held.id !== member.id))}
        />
      ))}
      <View style={{ padding: Spacing.four, gap: Spacing.three }}>
        <TextField label={t('newGroup.search')} value={search} onChangeText={setSearch} plain />
        {searchError !== null && <Banner kind="error" text={searchError} />}
      </View>
      {found
        ?.filter(({ account }) => account.id !== me.id)
        .map((one) => {
          const added = members.some((member) => member.id === one.account.id);
          // A closed account, and one whose user name this device knows with another account, is not offered a place.
          const offered = canReceive(one) && !added;
          return (
            <ListRow
              key={one.account.id}
              title={one.account.displayName}
              subtitle={`@${one.account.username}, ${t(`kind.${one.account.kind}`)}`}
              note={added ? t('newGroup.added') : one.closed ? t('group.member.closed') : undefined}
              onPress={offered ? () => setMembers([...members, one.account]) : undefined}
            />
          );
        })}
      <View style={{ padding: Spacing.four, gap: Spacing.three }}>
        {error !== null && <Banner kind="error" text={error} />}
        <Button label={t('newGroup.submit')} onPress={submit} loading={busy} />
      </View>
    </Screen>
  );
});
