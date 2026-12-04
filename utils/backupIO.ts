import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { backupFileName, makeBackup } from '@/lib/backup';
import { todayYMD } from '@/lib/dates';
import type { Data } from '@/lib/types';

/** Write the backup JSON to a file and open the share sheet (WhatsApp, Drive, Gmail...). */
export async function exportBackup(data: Data): Promise<void> {
  const file = new File(Paths.cache, backupFileName(data.settings.studio, todayYMD()));
  if (file.exists) file.delete();
  file.create();
  await file.write(JSON.stringify(makeBackup(data, new Date().toISOString())));
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing is not available on this phone');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Where to save the backup?', UTI: 'public.json' });
}

/** Let the user pick a backup file; returns its text, or null if they cancelled. */
export async function pickBackupText(): Promise<string | null> {
  const r = await DocumentPicker.getDocumentAsync({
    type: ['application/json', 'text/plain', '*/*'],
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (r.canceled || !r.assets?.[0]) return null;
  return new File(r.assets[0].uri).text();
}
