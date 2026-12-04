/**
 * Client status link (spec 12.4): the link and the WhatsApp texts. The page is docs/status.html; the data comes
 * from the server function booking_status(token), which shows no private data.
 */
import { STAGES } from './types';
import { firstName } from './whatsapp';

/** status.html#t=<token>&u=<cloud url>&k=<anon key>. The part after # stays on the client's phone. */
export function statusLink(pageUrl: string, cloudUrl: string, anonKey: string, token: string): string {
  if (!pageUrl || !/^[0-9a-f]{64}$/.test(token)) return '';
  const q = new URLSearchParams({ t: token, u: cloudUrl.replace(/\/$/, ''), k: anonKey });
  return `${pageUrl.replace(/#.*$/, '')}#${q.toString()}`;
}

export const shareStatusText = (client: string, link: string) => `Hi ${firstName(client)}, track your photos here: ${link}`;

/** "Your album is now at Album print stage." (English, client message) */
export function stageText(client: string, stage: number, link: string): string {
  const name = STAGES[stage] ?? '';
  const head =
    stage >= STAGES.length - 1
      ? `Hi ${firstName(client)}, your photos are delivered! 🎉`
      : `Hi ${firstName(client)}, your album is now at the "${name}" stage.`;
  return link ? `${head} Track here: ${link}` : head;
}
