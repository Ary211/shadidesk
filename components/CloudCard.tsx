/** Settings → Cloud sync: status, changes waiting, sync now, repair, safety copies. */
import { formatDistanceToNow } from 'date-fns';
import { useState } from 'react';
import { Platform, View } from 'react-native';
import { isOffice } from '@/lib/auth';
import { useAuth } from '@/store/useAuth';
import { useSync } from '@/store/useSync';
import { listSafetyCopies, shareSafetyCopy } from '@/utils/backupIO';
import { confirm } from './Dialog';
import { askUploadDialog, SYNC_TEXT } from './SyncChip';
import { Banner, Btn, Card, Note, Title, Txt } from './ui';

export function CloudCard() {
  const s = useSync();
  const studio = useAuth((a) => (a.status === 'signedIn' ? a.studio : null));
  const [copies] = useState(() => (Platform.OS === 'web' ? [] : safeList()));
  if (!studio || !isOffice(studio.role)) return null;

  const last = s.lastSync ? formatDistanceToNow(new Date(s.lastSync), { addSuffix: true }) : 'never';
  return (
    <Card>
      <Title size={22}>Cloud sync</Title>
      <Txt>
        {s.status === 'off' ? 'Not syncing yet' : SYNC_TEXT[s.status]} · last sync {last}
      </Txt>
      {s.pending > 0 ? <Txt muted>{s.pending} change(s) on this phone waiting to upload.</Txt> : null}
      {s.status === 'error' && s.message ? <Banner tone="red">{s.message}</Banner> : null}
      {s.askUpload ? (
        <Banner tone="gold">This phone has old data. Decide whether to upload it to {studio.name}.</Banner>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {s.askUpload ? (
          <Btn label="Upload old data?" kind="primary" onPress={() => askUploadDialog(studio.name)} />
        ) : (
          <Btn label="Sync now" kind="primary" loading={s.status === 'syncing'} onPress={() => void s.syncNow()} />
        )}
        <Btn
          small
          kind="ghost"
          label="Full re-sync"
          onPress={() => confirm('Re-match all data with the cloud? Nothing is deleted. May take a minute.', () => s.fullResync(), 'Yes')}
        />
      </View>
      <Note>Works offline: changes wait on this phone and upload when internet is back. Other phones update live.</Note>
      {copies.length ? (
        <View style={{ gap: 6 }}>
          <Txt w="semibold">Safety copies on this phone</Txt>
          <Note>Saved automatically before the app ever clears data here. Share one to keep it, or restore it with "Restore from backup file".</Note>
          {copies.slice(0, 3).map((name) => (
            <Btn key={name} small label={`Share ${name.replace(/\.json$/, '')}`} onPress={() => void shareSafetyCopy(name)} />
          ))}
        </View>
      ) : null}
    </Card>
  );
}

function safeList(): string[] {
  try {
    return listSafetyCopies();
  } catch {
    return [];
  }
}
