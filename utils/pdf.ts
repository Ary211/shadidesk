import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

const safeName = (s: string) =>
  s
    .replace(/[^\w\- ]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'shaadidesk';

/**
 * HTML -> PDF -> share sheet (pick WhatsApp, then the client's chat).
 * On web there's no file sharing, so it opens the browser's print dialog ("Save as PDF").
 */
export async function sharePdf(html: string, name: string, title = 'PDF bhejo'): Promise<void> {
  if (Platform.OS === 'web') {
    await Print.printAsync({ html });
    return;
  }
  const { uri } = await Print.printToFileAsync({ html, base64: false });
  // Give it a readable name ("Invoice-SD-2026-27-001.pdf" instead of a random id) before sharing.
  const src = new File(uri);
  const dest = new File(Paths.cache, safeName(name) + '.pdf');
  if (dest.exists) dest.delete();
  src.move(dest);
  if (!(await Sharing.isAvailableAsync())) throw new Error('Is phone pe share nahi ho sakta');
  await Sharing.shareAsync(dest.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
}
