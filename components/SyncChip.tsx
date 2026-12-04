/** Small sync status chip (in the header) + the host that starts sync and asks "Upload old data?". */
import Ionicons from '@expo/vector-icons/Ionicons';
import { useEffect } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { isOffice } from '@/lib/auth';
import { useAuth } from '@/store/useAuth';
import { type SyncStatus, useSync } from '@/store/useSync';
import { showDialog } from './Dialog';
import { Txt } from './ui';

export const SYNC_TEXT: Record<SyncStatus, string> = {
  off: '',
  synced: 'Synced',
  syncing: 'Syncing…',
  offline: 'Offline — will sync later',
  error: 'Sync problem — tap to retry',
};

const ICON: Record<SyncStatus, keyof typeof Ionicons.glyphMap> = {
  off: 'cloud-outline',
  synced: 'cloud-done-outline',
  syncing: 'sync-outline',
  offline: 'cloud-offline-outline',
  error: 'alert-circle-outline',
};

/** For the maroon header: white text, short. */
export function SyncChip() {
  const { c } = useTheme();
  const status = useSync((s) => s.status);
  const pending = useSync((s) => s.pending);
  const ask = useSync((s) => s.askUpload);
  const studioName = useAuth((s) => s.studio?.name ?? '');
  if (ask)
    return (
      <Pressable
        onPress={() => askUploadDialog(studioName)}
        accessibilityRole="button"
        style={{ marginRight: 12, paddingHorizontal: 10, minHeight: 32, borderRadius: 16, justifyContent: 'center', backgroundColor: c.gold }}
      >
        <Txt size={12} w="bold" color={c.onGold}>
          Upload old data?
        </Txt>
      </Pressable>
    );
  if (status === 'off') return null;
  const label = status === 'offline' && pending > 0 ? `Offline · ${pending} waiting` : SYNC_TEXT[status];
  return (
    <Pressable
      onPress={() => void useSync.getState().syncNow()}
      accessibilityRole="button"
      accessibilityLabel={`${SYNC_TEXT[status]}. Tap to sync now.`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        marginRight: 12,
        paddingHorizontal: 10,
        minHeight: 32,
        borderRadius: 16,
        backgroundColor: status === 'error' ? c.redBg : 'rgba(255,255,255,0.14)',
      }}
    >
      <Ionicons name={ICON[status]} size={15} color={status === 'error' ? c.red : c.onRail} />
      <Txt size={12} w="semibold" color={status === 'error' ? c.red : c.onRail} numberOfLines={1}>
        {label}
      </Txt>
    </Pressable>
  );
}

/** Mounted once at the root: starts/stops sync with the login and asks before uploading old data. */
export function SyncHost() {
  const studioId = useAuth((s) => (s.status === 'signedIn' && s.studio && isOffice(s.studio.role) ? s.studio.id : null));
  const studioName = useAuth((s) => s.studio?.name ?? '');
  const ask = useSync((s) => s.askUpload);

  useEffect(() => {
    if (studioId) useSync.getState().start();
    else useSync.getState().stop();
    return () => useSync.getState().stop();
  }, [studioId]);

  useEffect(() => {
    if (ask) askUploadDialog(studioName);
  }, [ask, studioName]);

  return <View style={{ display: 'none' }} />;
}

/** "Upload old data?" — also reopened from the header chip if the dialog was dismissed. */
export function askUploadDialog(studioName: string) {
  showDialog({
    title: 'Upload old data?',
    message: `This phone already has bookings. Upload them to "${studioName}" so your team sees them too? Nothing is duplicated, and a safety copy is kept on this phone either way.`,
    buttons: [
      {
        label: 'No, start empty',
        kind: 'plain',
        onPress: () =>
          showDialog({
            title: 'Start without the old data?',
            message: 'The old data is saved as a safety copy (Settings → Cloud sync) and cleared from the screens. You can restore it later.',
            buttons: [
              { label: 'Back', onPress: () => askUploadDialog(studioName) },
              { label: 'Yes, start empty', kind: 'danger', onPress: () => useSync.getState().answerUpload(false) },
            ],
          }),
      },
      { label: 'Yes, upload', kind: 'primary', onPress: () => useSync.getState().answerUpload(true) },
    ],
  });
}
