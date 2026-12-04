import { fingerprintOf } from '@cq/protocol';
import type { Account } from '@cq/protocol';
import { useEffect, useState } from 'react';

import { Banner } from '@/components/Banner';
import { t } from '@/i18n/strings';
import { learnNames } from '@/lib/directory';

/**
 * The warning for an account that the server shows under a user name which this device, for the logged-in
 * account `myId`, first saw with another account. It gives both fingerprints, for the user to compare with
 * the person. For any other account it draws nothing.
 */
export function NameWarning({ myId, account }: { myId: string; account: Account }) {
  // The id that the device first saw under the user name. Null until what the device remembers has been read.
  const [knownId, setKnownId] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    // Only reads: the screen that shows this account has already told the device about it.
    void learnNames(myId, []).then((names) => current && setKnownId(names.get(account.username) ?? null));
    return () => {
      current = false;
    };
  }, [myId, account.username]);

  if (knownId === null || knownId === account.id) return null;
  return (
    <Banner
      kind="warning"
      text={t('directory.nameWarning', { username: account.username, known: fingerprintOf(knownId), shown: fingerprintOf(account.id) })}
    />
  );
}
