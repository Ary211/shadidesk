import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { confirm, showDialog } from '@/components/Dialog';
import { ChipSelect, Field } from '@/components/form';
import { Banner, Btn, Card, Note, Screen, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { parseBackup } from '@/lib/backup';
import { todayYMD } from '@/lib/dates';
import { parseAmount } from '@/lib/money';
import { parseMuhuratInput } from '@/lib/peak';
import { SPLIT_KEYS, type Settings, type SplitKey } from '@/lib/types';
import { normalizeIndianMobile } from '@/lib/whatsapp';
import { newId } from '@/db';
import * as A from '@/store/actions';
import { useStore } from '@/store/useStore';
import { exportBackup, pickBackupText } from '@/utils/backupIO';

type Form = Omit<Settings, 'markup' | 'isSample'> & { markup: string; muhurat: string };

const toForm = (s: Settings, muhurat: string[]): Form => ({ ...s, markup: String(s.markup), muhurat: muhurat.join(', ') });

export default function Studio() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const clearAll = useStore((s) => s.clearAll);
  const loadSample = useStore((s) => s.loadSample);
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
    if (f.upi.trim() && !/^[\w.-]+@[\w.-]+$/.test(f.upi.trim())) e.upi = 'UPI ID jaise naam@bank';
    const mk = parseAmount(f.markup);
    if (mk === null || mk > 200) e.markup = '0 se 200 ke beech';
    if (muh.invalid.length) e.muhurat = `Galat: ${muh.invalid.slice(0, 3).join(', ')}`;
    setErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const ok =
      (await A.saveSettings({
        studio: f.studio.trim(),
        owner: f.owner.trim(),
        phone: f.phone.trim() ? (normalizeIndianMobile(f.phone) ?? '') : '',
        upi: f.upi.trim(),
        split: f.split,
        markup: mk ?? 20,
        reminderTemplate: f.reminderTemplate,
        quoteTemplate: f.quoteTemplate,
        isSample: data.settings.isSample,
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
      <Btn label="Save karo" kind="primary" disabled={busy} onPress={save} />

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
              confirm('Saari bookings, crew aur leads hat jayenge. Settings aur muhurat dates rahenge. Pehle backup le lo!', async () => {
                await clearAll();
                setMsg('Sab khaali ho gaya. Ab apna data daalo.');
              })
            }
          />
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
        </View>
      </Card>
    </Screen>
  );
}
