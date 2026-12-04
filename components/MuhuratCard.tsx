/**
 * Settings → Muhurat: pick the region (central dates come from Bayana), explain long-press marks,
 * link to the admin screen for Bayana admins. No typing dates any more.
 */
import { router } from 'expo-router';
import { useState } from 'react';
import { getDb } from '@/db';
import { isRegion, REGION_LABEL, REGIONS, type Region } from '@/lib/muhurat';
import { updateStudio } from '@/services/auth';
import { cachedCityDemand, refreshMuhurat } from '@/services/muhurat';
import { useAuth } from '@/store/useAuth';
import { useMuhurat } from '@/store/useMuhurat';
import { useStore } from '@/store/useStore';
import { ChipSelect } from './form';
import { Btn, Card, Note, Title, Txt } from './ui';

export function MuhuratCard() {
  const studio = useAuth((s) => (s.status === 'signedIn' ? s.studio : null));
  const loadStudio = useAuth((s) => s.loadStudio);
  const isAdmin = useMuhurat((s) => s.isAdmin);
  const data = useStore((s) => s.data);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const owner = studio?.role === 'owner' || studio?.role === 'manager';
  const mine = data.muhuratOverrides.length;

  const pick = async (r: Region) => {
    if (!studio || busy) return;
    setBusy(true);
    setMsg('');
    try {
      await updateStudio(studio.id, { region: r });
      await loadStudio();
      const db = await getDb();
      await refreshMuhurat(db, studio.id, r, true);
      useMuhurat.getState().setCityBusy(await cachedCityDemand(db));
      await useStore.getState().reload();
      setMsg(`Region saved ✓ ${REGION_LABEL[r]} muhurat dates downloaded.`);
    } catch {
      setMsg('Could not save the region. Check the internet and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Title size={22}>Muhurat dates</Title>
      {studio ? (
        <>
          <ChipSelect<Region>
            label={busy ? 'Saving…' : 'Your region'}
            options={REGIONS}
            render={(r) => REGION_LABEL[r]}
            value={isRegion(studio.region) ? studio.region : null}
            onChange={(v) => owner && void pick(v)}
          />
          {!studio.region ? <Txt w="semibold">Pick your region to get this year's muhurat dates automatically.</Txt> : null}
          {msg ? <Txt size={14}>{msg}</Txt> : null}
        </>
      ) : (
        <Note>Log in to get muhurat dates for your region automatically. Until then the built-in North India list is used.</Note>
      )}
      <Note>
        Bayana's team adds muhurat dates for each region every year — no typing needed. If your pandit says otherwise, long-press that
        date in the Calendar to mark or unmark it for your studio only{mine ? ` (you have ${mine} own mark${mine > 1 ? 's' : ''})` : ''}.
        Dates with 2+ of your own inquiries/bookings (🔥) count as peak dates too.
      </Note>
      {isAdmin ? <Btn small label="Admin: central muhurat dates" onPress={() => router.push('/admin-muhurat')} /> : null}
    </Card>
  );
}
