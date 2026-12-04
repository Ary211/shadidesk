import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { CloudCard } from '@/components/CloudCard';
import { confirm, showDialog } from '@/components/Dialog';
import { PackagesCard } from '@/components/Packages';
import { ContractTemplateCard, ShotTemplatesCard, TeamCard } from '@/components/Phase7';
import { ChipSelect, Field } from '@/components/form';
import { Banner, Btn, Card, Note, Screen, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { parseBackup } from '@/lib/backup';
import { isValidGstin } from '@/lib/gst';
import { isValidVpa } from '@/lib/upi';
import { todayYMD } from '@/lib/dates';
import { parseAmount } from '@/lib/money';
import { parseMuhuratInput } from '@/lib/peak';
import { SPLIT_KEYS, type Settings, type SplitKey } from '@/lib/types';
import { normalizeIndianMobile } from '@/lib/whatsapp';
import { newId } from '@/db';
import * as A from '@/store/actions';
import { useStore } from '@/store/useStore';
import { useSync } from '@/store/useSync';
import { exportBackup, pickBackupText } from '@/utils/backupIO';

type Form = Omit<Settings, 'markup' | 'isSample' | 'gstRate' | 'invoiceNext' | 'invoiceFy'> & {
  markup: string;
  gstRate: string;
  muhurat: string;
};

const toForm = (s: Settings, muhurat: string[]): Form => ({
  ...s,
  markup: String(s.markup),
  gstRate: String(s.gstRate),
  muhurat: muhurat.join(', '),
});

export default function Studio() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const clearAll = useStore((s) => s.clearAll);
  const loadSample = useStore((s) => s.loadSample);
  const loggedIn = useSync((s) => !!s.userId);
  const [f, setF] = useState<Form>(() => toForm(data.settings, data.muhurat));
  const [err, setErr] = useState<Partial<Record<keyof Form, string>>>({});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  // Reload the form when data is replaced (restore / reset / sample).
  useEffect(() => {
    setF(toForm(data.settings, data.muhurat));
    setErr({});
  }, [data.settings, data.muhurat]);

  const set = (k: keyof Form) => (v: string) => {
    setF((p) => ({ ...p, [k]: v }));
    setMsg('');
  };
  const muh = useMemo(() => parseMuhuratInput(f.muhurat), [f.muhurat]);

  const save = async () => {
    const e: typeof err = {};
    if (!f.studio.trim()) e.studio = 'Studio ka naam daalo';
    if (f.phone.trim() && !normalizeIndianMobile(f.phone)) e.phone = '10 digit mobile';
    if (f.upi.trim() && !isValidVpa(f.upi)) e.upi = 'UPI ID jaise naam@bank';
    if (f.gstin.trim() && !isValidGstin(f.gstin)) e.gstin = '15 character GSTIN (jaise 03ABCDE1234F1Z5)';
    const gr = parseAmount(f.gstRate);
    if (gr === null || gr > 28) e.gstRate = '0 se 28 ke beech';
    if (!/^[A-Za-z0-9-]{1,10}$/.test(f.invoicePrefix.trim())) e.invoicePrefix = '1-10 letters/numbers';
    if (f.reviewLink.trim() && !/^https?:\/\/\S+$/.test(f.reviewLink.trim())) e.reviewLink = 'https:// se shuru hona chahiye';
    const mk = parseAmount(f.markup);
    if (mk === null || mk > 200) e.markup = '0 se 200 ke beech';
    if (muh.invalid.length) e.muhurat = `Galat: ${muh.invalid.slice(0, 3).join(', ')}`;
    setErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const ok =
      (await A.saveSettings({
        ...data.settings,
        studio: f.studio.trim(),
        owner: f.owner.trim(),
        phone: f.phone.trim() ? (normalizeIndianMobile(f.phone) ?? '') : '',
        upi: f.upi.trim(),
        split: f.split,
        markup: mk ?? 20,
        reminderTemplate: f.reminderTemplate,
        quoteTemplate: f.quoteTemplate,
        isSample: data.settings.isSample,
        gstin: f.gstin.trim().toUpperCase(),
        address: f.address.trim(),
        gstRate: gr ?? 18,
        invoicePrefix: f.invoicePrefix.trim().toUpperCase(),
        reviewLink: f.reviewLink.trim(),
      })) && (await A.saveMuhurat(muh.dates));
    setBusy(false);
    setMsg(ok ? 'Settings save ho gayi ✓' : '');
  };

  const doExport = async () => {
    try {
      await exportBackup(data);
    } catch (e) {
      showDialog({
        title: 'Backup nahi bana',
        message: e instanceof Error ? e.message : String(e),
        buttons: [{ label: 'Theek hai', kind: 'primary' }],
      });
    }
  };

  const doImport = async () => {
    let text: string | null;
    try {
      text = await pickBackupText();
    } catch (e) {
      showDialog({
        title: 'File nahi khuli',
        message: e instanceof Error ? e.message : String(e),
        buttons: [{ label: 'Theek hai', kind: 'primary' }],
      });
      return;
    }
    if (text === null) return;
    const r = parseBackup(text, todayYMD(), newId);
    if (!r.ok) {
      showDialog({ title: 'Backup sahi nahi', message: r.error, buttons: [{ label: 'Theek hai', kind: 'primary' }] });
      return;
    }
    const k = r.counts;
    showDialog({
      title: 'Backup wapas lao?',
      message: `Isme ${k.bookings} bookings, ${k.events} events, ${k.payments} payments, ${k.crew} crew aur ${k.leads} leads hain${r.format === 'prototype' ? ' (purane web app ka backup)' : ''}. Abhi ka saara data iski jagah aa jayega.`,
      buttons: [
        { label: 'Nahi' },
        {
          label: 'Haan, restore karo',
          kind: 'primary',
          onPress: async () => {
            if (await A.restoreData(r.data)) setMsg('Backup restore ho gaya ✓');
          },
        },
      ],
    });
  };

  return (
    <Screen>
      <View>
        <Title size={30}>Studio settings</Title>
        <Txt muted>Sab kuch is phone mein save hota hai, internet ki zaroorat nahi.</Txt>
      </View>

      <Btn label="📊 Reports dekho" onPress={() => router.push('/reports')} />

      <Card>
        <Field label="Studio ka naam" value={f.studio} onChangeText={set('studio')} error={err.studio} />
        <Field label="Aapka naam" value={f.owner} onChangeText={set('owner')} />
        <Field label="Phone" keyboardType="phone-pad" value={f.phone} onChangeText={set('phone')} error={err.phone} />
        <Field label="UPI ID" autoCapitalize="none" value={f.upi} onChangeText={set('upi')} error={err.upi} placeholder="studio@okaxis" />
        <ChipSelect<SplitKey>
          label="Default payment split"
          options={SPLIT_KEYS}
          value={f.split}
          onChange={(v) => setF((p) => ({ ...p, split: v }))}
        />
        <Field
          label="Muhurat date pe price kitna badhao (%)"
          keyboardType="number-pad"
          value={f.markup}
          onChangeText={set('markup')}
          error={err.markup}
        />
      </Card>

      <Card>
        <Title size={22}>Invoice aur GST</Title>
        <Field label="Studio address (invoice pe)" multiline value={f.address} onChangeText={set('address')} style={{ minHeight: 70 }} />
        <Field
          label="GSTIN (agar registered ho)"
          autoCapitalize="characters"
          maxLength={15}
          value={f.gstin}
          onChangeText={set('gstin')}
          error={err.gstin}
          placeholder="03ABCDE1234F1Z5"
        />
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <View style={{ flex: 1 }}>
            <Field label="Default GST %" keyboardType="number-pad" value={f.gstRate} onChangeText={set('gstRate')} error={err.gstRate} />
          </View>
          <View style={{ flex: 1 }}>
            <Field
              label="Invoice prefix"
              autoCapitalize="characters"
              value={f.invoicePrefix}
              onChangeText={set('invoicePrefix')}
              error={err.invoicePrefix}
            />
          </View>
        </View>
        <Note>
          Invoice number aise banenge: {(f.invoicePrefix.trim() || 'SD').toUpperCase()}/{data.settings.invoiceFy || 'YYYY-YY'}/
          {String(data.settings.invoiceNext).padStart(3, '0')} (har April 001 se dobara).
        </Note>
        <Field
          label="Google review link"
          autoCapitalize="none"
          keyboardType="url"
          value={f.reviewLink}
          onChangeText={set('reviewLink')}
          error={err.reviewLink}
          placeholder="https://g.page/r/..."
        />
        <Note>
          Google Business Profile → "Ask for reviews" → link copy karke yahan daalo. Delivery ke baad "Review maango" se yahi jayega.
        </Note>
      </Card>

      <Card>
        <Title size={22}>Muhurat dates</Title>
        <Note>YYYY-MM-DD, comma ya nayi line se. Sample list North India ki hai — apne pandit/panchang se milao.</Note>
        <Field
          label={`${muh.dates.length} dates`}
          multiline
          value={f.muhurat}
          onChangeText={set('muhurat')}
          error={err.muhurat}
          style={{ minHeight: 140 }}
        />
        {muh.invalid.length ? <Txt color={c.red}>Yeh dates samajh nahi aayi: {muh.invalid.slice(0, 5).join(', ')}</Txt> : null}
      </Card>

      <Card>
        <Title size={22}>Messages</Title>
        <Field
          label="Payment reminder"
          multiline
          value={f.reminderTemplate}
          onChangeText={set('reminderTemplate')}
          style={{ minHeight: 120 }}
        />
        <Note>Placeholders: {'{client} {amount} {label} {due} {studio} {upi}'}</Note>
        <Field label="Lead quote" multiline value={f.quoteTemplate} onChangeText={set('quoteTemplate')} style={{ minHeight: 120 }} />
        <Note>Placeholders: {'{name} {events} {date} {budget} {studio}'}</Note>
      </Card>

      {msg ? <Banner tone="green">{msg}</Banner> : null}
      {Object.keys(err).length ? <Banner>Upar kuch galat hai, laal wali jagah dekho.</Banner> : null}
      <Btn label="Save karo" kind="primary" disabled={busy} onPress={save} />

      <PackagesCard />
      <ContractTemplateCard />
      <ShotTemplatesCard />

      <CloudCard />
      <TeamCard />

      <Card>
        <Title size={22}>Backup</Title>
        <Txt>
          Poora data ek file mein nikaal ke WhatsApp/Drive/Email pe safe rakh lo. Phone kho gaya ya badla toh yahi file se sab wapas aa
          jayega.
        </Txt>
        <View style={{ gap: 8 }}>
          <Btn label="Backup file banao aur share karo" kind="primary" onPress={doExport} />
          <Btn label="Backup file se wapas lao" onPress={doImport} />
        </View>
      </Card>

      <Card>
        <Title size={22}>Reset</Title>
        <View style={{ gap: 8 }}>
          <Btn
            label="Sab khaali karo"
            kind="danger"
            onPress={() =>
              confirm(
                `Saari bookings, crew, leads, packages aur kharche hat jayenge${loggedIn ? ' (cloud aur doosre phones se bhi)' : ''}. Settings aur muhurat dates rahenge. Pehle backup le lo!`,
                async () => {
                  await clearAll();
                  setMsg('Sab khaali ho gaya. Ab apna data daalo.');
                },
              )
            }
          />
          {loggedIn ? (
            <Note>Cloud login ke saath sample data nahi aata (aapka asli data cloud mein hai).</Note>
          ) : (
            <Btn
              label="Sample data wapas lao"
              onPress={() =>
                confirm(
                  'Abhi ka data hata ke sample data wapas aayega.',
                  async () => {
                    await loadSample();
                    setMsg('Sample data aa gaya.');
                  },
                  'Haan, sample lao',
                )
              }
            />
          )}
        </View>
      </Card>
    </Screen>
  );
}
