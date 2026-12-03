import * as Clipboard from 'expo-clipboard';
import { Linking, Share } from 'react-native';
import { showDialog } from '@/components/Dialog';
import { waLink } from '@/lib/whatsapp';

/** Open a WhatsApp chat with the text pre-filled. Shows a dialog instead of failing silently. */
export async function openWhatsApp(phone: string, text?: string): Promise<void> {
  try {
    await Linking.openURL(waLink(phone, text));
  } catch {
    showDialog({
      title: 'WhatsApp nahi khula',
      message: 'Phone mein WhatsApp install hai? Message copy kar diya hai, khud paste kar lo.',
      buttons: [{ label: 'Theek hai', kind: 'primary' }],
    });
    if (text) await Clipboard.setStringAsync(text).catch(() => undefined);
  }
}

export async function shareText(text: string): Promise<void> {
  await Share.share({ message: text }).catch(() => undefined);
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await Clipboard.setStringAsync(text);
    return true;
  } catch {
    return false;
  }
}

export async function callPhone(phone: string): Promise<void> {
  await Linking.openURL('tel:' + phone).catch(() => undefined);
}
