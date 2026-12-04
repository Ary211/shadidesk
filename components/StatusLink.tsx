/**
 * Booking screen: the client status link (share, new link, turn off) and, after a delivery stage change, a one-tap
 * "tell the client" WhatsApp message with the link.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { shareStatusText, stageText, statusLink } from '@/lib/statusLink';
import type { Booking } from '@/lib/types';
import { STAGES } from '@/lib/types';
import { cloudKeys, STATUS_PAGE_URL } from '@/services/cloud';
import { revokeStatus, StatusLinkError, statusInfo, statusToken } from '@/services/statusLink';
import { cloudStudioId, useAuth } from '@/store/useAuth';
import { useSync } from '@/store/useSync';
import { copyText, openWhatsApp } from '@/utils/share';
import { confirm } from './Dialog';
import { Banner, Btn, Card, Note, Title, Txt } from './ui';

const errText = (e: unknown) => (e instanceof StatusLinkError ? e.message : 'Something went wrong. Try again.');

export function StatusLinkCard({ b }: { b: Booking }) {
  const sid = useAuth(() => cloudStudioId());
  const [info, setInfo] = useState<{ hasLink: boolean; views: number } | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [stageMoved, setStageMoved] = useState<number | null>(null);
  const firstStage = useRef(b.stage);

  const load = useCallback(async () => {
    if (!sid) return;
    try {
      setInfo((await statusInfo(sid, b.id)) ?? { hasLink: false, views: 0 });
    } catch {
      setInfo(null);
    }
  }, [sid, b.id]);
  useEffect(() => void load(), [load]);
  // A stage change on this screen: offer to tell the client (only if they already have a link).
  useEffect(() => {
    if (b.stage !== firstStage.current) {
      firstStage.current = b.stage;
      setStageMoved(b.stage);
    }
  }, [b.stage]);

  if (!sid || !STATUS_PAGE_URL) return null;

  const link = async (regenerate = false) => {
    const { url, key } = cloudKeys();
    // The page reads the booking from the cloud: upload local changes first.
    void useSync.getState().syncNow();
    return statusLink(STATUS_PAGE_URL, url, key, await statusToken(sid, b.id, regenerate));
  };
  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setMsg('');
    try {
      await f();
      await load();
    } catch (e) {
      setMsg(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Title size={22}>Client status link</Title>
      <Txt size={14} muted>
        A private page for {b.client.split(' ')[0]}: delivery progress, event dates, files when ready, balance with a Pay button.
        No crew, notes or other bookings.
      </Txt>
      {stageMoved !== null && info?.hasLink ? (
        <Banner tone="gold">
          Now at "{STAGES[stageMoved]}".{' '}
          <Txt
            w="bold"
            style={{ textDecorationLine: 'underline' }}
            onPress={() =>
              void run(async () => {
                await openWhatsApp(b.phone, stageText(b.client, stageMoved, await link()));
                setStageMoved(null);
              })
            }
          >
            Tell the client on WhatsApp
          </Txt>
        </Banner>
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        <Btn
          small
          kind="whatsapp"
          label={info?.hasLink ? 'Share link' : 'Create + share link'}
          loading={busy}
          onPress={() => void run(async () => openWhatsApp(b.phone, shareStatusText(b.client, await link())))}
        />
        {info?.hasLink ? (
          <>
            <Btn small label="Copy" onPress={() => void run(async () => copyText(await link()))} />
            <Btn
              small
              label="New link"
              onPress={() => confirm('Make a new link? The old one stops working at once.', () => void run(() => link(true)), 'New link')}
            />
            <Btn
              small
              kind="ghost"
              label="Turn off"
              onPress={() => confirm('Turn off the client link? It stops working at once.', () => void run(() => revokeStatus(sid, b.id)), 'Turn off')}
            />
          </>
        ) : null}
      </View>
      {info?.hasLink ? <Note>Opened {info.views} time{info.views === 1 ? '' : 's'}.</Note> : null}
      {msg ? <Banner>{msg}</Banner> : null}
    </Card>
  );
}
