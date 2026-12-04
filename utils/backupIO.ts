import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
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

/* ---------- safety copies: taken automatically before the app ever clears data on this phone ---------- */

const SAFETY_DIR = 'bayana-safety';
const WEB_KEY = 'bayana_safety_copies';

/** Saves a full backup inside the app's own storage. Throws if it can't: callers must not clear data then. */
export async function saveSafetyCopy(data: Data, reason: string): Promise<string> {
  const name = `${reason}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  const text = JSON.stringify(makeBackup(data, new Date().toISOString()));
  if (Platform.OS === 'web') {
    const list = JSON.parse((await AsyncStorage.getItem(WEB_KEY)) ?? '[]') as { name: string; text: string }[];
    await AsyncStorage.setItem(WEB_KEY, JSON.stringify([...list, { name, text }].slice(-5)));
    return name;
  }
  const dir = new Directory(Paths.document, SAFETY_DIR);
  if (!dir.exists) dir.create();
  const file = new File(dir, name);
  file.create();
  await file.write(text);
  if (!file.exists || file.size < 10) throw new Error('Could not save a safety copy');
  return name;
}

export function listSafetyCopies(): string[] {
  if (Platform.OS === 'web') return [];
  const dir = new Directory(Paths.document, SAFETY_DIR);
  if (!dir.exists) return [];
  return dir
    .list()
    .filter((f): f is File => f instanceof File && f.name.endsWith('.json'))
    .map((f) => f.name)
    .sort()
    .reverse();
}

/** Share a safety copy (save it to Drive / WhatsApp, or restore it later from Settings → Restore). */
export async function shareSafetyCopy(name: string): Promise<void> {
  const file = new File(new Directory(Paths.document, SAFETY_DIR), name);
  await Sharing.shareAsync(file.uri, { mimeType: 'application/json', dialogTitle: 'Save the safety copy', UTI: 'public.json' });
}
