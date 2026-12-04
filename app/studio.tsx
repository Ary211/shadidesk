import { router } from 'expo-router';
import { AutopilotSettings } from '@/components/Autopilot';
import { HoldSettings } from '@/components/DateHold';
import { ProfitSettings } from '@/components/ProfitEstimate';
import { useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { AccountCard } from '@/components/AccountCard';
import { confirm, showDialog } from '@/components/Dialog';
import { PackagesCard } from '@/components/Packages';
import { ContractTemplateCard, ShotTemplatesCard } from '@/components/Phase7';
import { ChipSelect, Field, ToggleRow } from '@/components/form';
import { remindersOn, setRemindersOn } from '@/services/notifications';
import { Banner, Btn, Card, Note, Screen, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { parseBackup } from '@/lib/backup';
import { isValidGstin, isValidInvoicePrefix, isValidSac, stateFromGstin, stateLabel } from '@/lib/gst';
import { DEFAULT_QUOTE_TERMS } from '@/lib/quotes';
import { StatePicker } from '@/components/StatePicker';
import { isValidVpa } from '@/lib/upi';
import { todayYMD } from '@/lib/dates';
import { parseAmount } from '@/lib/money';
import { SETTINGS_EXTRAS, SPLIT_KEYS, type Settings, type SplitKey } from '@/lib/types';
import { normalizeIndianMobile } from '@/lib/whatsapp';
import { newId } from '@/db';
import * as A from '@/store/actions';
import { useStore } from '@/store/useStore';
import { CloudCard } from '@/components/CloudCard';
import { MuhuratCard } from '@/components/MuhuratCard';
import { PaymentsCard } from '@/components/Payments';
import { FEATURES } from '@/src/config/features';
import { isOffice } from '@/lib/auth';
import { useAuth, useRole } from '@/store/useAuth';
import { exportBackup, pickBackupText } from '@/utils/backupIO';

type Form = Omit<Settings, 'markup' | 'isSample' | 'gstRate' | 'invoiceNext' | 'invoiceFy' | 'gatewayFee'> & {
  markup: string;
  gstRate: string;
  gatewayFee: string;
};

const toForm = (s: Settings): Form => ({
  ...s,
  markup: String(s.markup),
  gstRate: String(s.gstRate),
  gatewayFee: String(s.gatewayFee),
});

export default function Studio() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const clearAll = useStore((s) => s.clearAll);
  const loadSample = useStore((s) => s.loadSample);
  const loggedIn = useAuth((s) => s.status === 'signedIn' && !!s.studio);
  const role = useRole();
  const [f, setF] = useState<Form>(() => toForm(data.settings));
  const [err, setErr] = useState<Partial<Record<keyof Form, string>>>({});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  // Reload the form when data is replaced (restore / reset / sample).
  useEffect(() => {
    setF(toForm(data.settings));
    setErr({});
  }, [data.settings]);

  const set = (k: keyof Form) => (v: string) => {
    setF((p) => ({ ...p, [k]: v }));
    setMsg('');
  };

  const save = async () => {
    const e: typeof err = {};
    if (!f.studio.trim()) e.studio = 'Enter the studio name';
    if (f.phone.trim() && !normalizeIndianMobile(f.phone)) e.phone = '10 digit mobile';
    if (f.upi.trim() && !isValidVpa(f.upi)) e.upi = 'UPI ID like name@bank';
    if (f.gstin.trim() && !isValidGstin(f.gstin)) e.gstin = '15 character GSTIN (jaise 03ABCDE1234F1Z5)';
    const gr = parseAmount(f.gstRate);
    if (gr === null || gr > 28) e.gstRate = 'Between 0 and 28';
    // A new prefix must keep invoice numbers within GST's 16 characters; an old longer one may stay as it is.
    if (f.invoicePrefix.trim() !== data.settings.invoicePrefix && !isValidInvoicePrefix(f.invoicePrefix))
      e.invoicePrefix = '1-4 letters/numbers';
    if (!isValidSac(f.sac)) e.sac = '6 digits starting with 99 (photography: 998383)';
    const gstState = stateFromGstin(f.gstin);
    if (gstState && f.state && gstState !== f.state) e.state = `Your GSTIN is from ${stateLabel(gstState)}`;
    if (f.gstin.trim() && !f.state && !gstState) e.state = 'Pick your state';
    if (f.reviewLink.trim() && !/^https?:\/\/\S+$/.test(f.reviewLink.trim())) e.reviewLink = 'Must start with https://';
    const mk = parseAmount(f.markup);
    if (mk === null || mk > 200) e.markup = 'Between 0 and 200';
    const gf = Number(f.gatewayFee.replace(',', '.'));
    if (!Number.isFinite(gf) || gf < 0 || gf > 10) e.gatewayFee = 'Between 0 and 10';
    setErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const ok = await A.saveSettings({
      ...data.settings,
      studio: f.studio.trim(),
      owner: f.owner.trim(),
      phone: f.phone.trim() ? (normalizeIndianMobile(f.phone) ?? '') : '',
      upi: f.upi.trim(),
      split: f.split,
      markup: mk ?? 15,
      reminderTemplate: f.reminderTemplate,
      quoteTemplate: f.quoteTemplate,
      isSample: data.settings.isSample,
      gstin: f.gstin.trim().toUpperCase(),
      address: f.address.trim(),
      gstRate: gr ?? 18,
      invoicePrefix: f.invoicePrefix.trim().toUpperCase(),
      reviewLink: f.reviewLink.trim(),
      gatewayFee: Math.round(gf * 100) / 100,
      state: f.state || gstState,
      sac: f.sac.trim(),
      quoteTerms: f.quoteTerms.trim(),
    });
    setBusy(false);
    setMsg(ok ? 'Settings saved ✓' : '');
  };

  const doExport = async () => {
    try {
      await exportBackup(data);
    } catch (e) {
      showDialog({
        title: 'Could not create backup',
        message: e instanceof Error ? e.message : String(e),
        buttons: [{ label: 'OK', kind: 'primary' }],
      });
    }
  };

  const doImport = async () => {
    let text: string | null;
    try {
      text = await pickBackupText();
    } catch (e) {
      showDialog({
        title: 'Could not open file',
        message: e instanceof Error ? e.message : String(e),
        buttons: [{ label: 'OK', kind: 'primary' }],
      });
      return;
    }
    if (text === null) return;
    const r = parseBackup(text, todayYMD(), newId);
    if (!r.ok) {
      showDialog({ title: 'Invalid backup', message: r.error, buttons: [{ label: 'OK', kind: 'primary' }] });
      return;
    }
    const k = r.counts;
    showDialog({
      title: 'Restore backup?',
      message: `It has ${k.bookings} bookings, ${k.events} events, ${k.payments} payments, ${k.crew} crew and ${k.leads} leads${r.format === 'prototype' ? ' (backup from the old web app)' : ''}. It will replace all current data.`,
      buttons: [
        { label: 'No' },
        {
          label: 'Yes, restore',
          kind: 'primary',
          onPress: async () => {
            if (await A.restoreData(r.data)) setMsg('Backup restored ✓');
          },
        },
      ],
    });
  };

  return (
    <Screen>
      <View>
        <Txt muted>Everything is saved on this phone; no internet needed.</Txt>
      </View>

      <Btn label="📊 View reports" onPress={() => router.push('/reports')} />

      <Card>
        <Field label="Studio name" value={f.studio} onChangeText={set('studio')} error={err.studio} />
        <Field label="Your name" value={f.owner} onChangeText={set('owner')} />
        <Field label="Phone" keyboardType="phone-pad" value={f.phone} onChangeText={set('phone')} error={err.phone} />
        <Field label="UPI ID" autoCapitalize="none" value={f.upi} onChangeText={set('upi')} error={err.upi} placeholder="studio@okaxis" />
        <ChipSelect<SplitKey>
          label="Default payment split"
          options={SPLIT_KEYS}
          value={f.split}
          onChange={(v) => setF((p) => ({ ...p, split: v }))}
        />
        <Field
          label="Price increase on peak dates (%)"
          keyboardType="number-pad"
          value={f.markup}
          onChangeText={set('markup')}
          error={err.markup}
        />
      </Card>

      <Card>
        <Title size={22}>Invoice & GST</Title>
        <Field label="Studio address (on invoice)" multiline value={f.address} onChangeText={set('address')} style={{ minHeight: 70 }} />
        <Field
          label="GSTIN (if registered)"
          autoCapitalize="characters"
          maxLength={15}
          value={f.gstin}
          onChangeText={(v) => {
            set('gstin')(v);
            // The first 2 digits of a GSTIN are the state: fill it in.
            const st = stateFromGstin(v);
            if (st) setF((p) => ({ ...p, state: st }));
          }}
          error={err.gstin}
          placeholder="03ABCDE1234F1Z5"
        />
        <StatePicker label="Studio state" value={f.state} onChange={set('state')} error={err.state} />
        <Note>
          {f.gstin.trim()
            ? 'Tax Invoice with GST. Client in another state → IGST, same state → CGST + SGST. Switch GST off on a booking for a Bill of Supply.'
            : 'No GSTIN: invoices go out as a plain Bill with no GST.'}
        </Note>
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
        <Field label="SAC code" keyboardType="number-pad" maxLength={6} value={f.sac} onChangeText={set('sac')} error={err.sac} />
        <Note>998383 = event photography & videography, usually 18% GST. Please confirm both with your CA once.</Note>
        <Note>
          Invoice numbers will look like: {(f.invoicePrefix.trim() || SETTINGS_EXTRAS.invoicePrefix).toUpperCase()}/
          {data.settings.invoiceFy || 'YYYY-YY'}/{String(data.settings.invoiceNext).padStart(3, '0')} (restarts at 001 every April).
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
          Google Business Profile → "Ask for reviews" → copy the link and paste it here. "Ask for review" after delivery sends this link.
        </Note>
      </Card>

      <PaymentsCard fee={f.gatewayFee} onFee={set('gatewayFee')} feeError={err.gatewayFee} />

      {FEATURES.muhurat ? <MuhuratCard /> : null}

      <ReminderCard />
      <AutopilotSettings />
      <HoldSettings />
      <ProfitSettings />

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
        <Field
          label="Quotation terms (PDF)"
          multiline
          value={f.quoteTerms}
          placeholder={DEFAULT_QUOTE_TERMS}
          onChangeText={set('quoteTerms')}
          style={{ minHeight: 120 }}
        />
        <Note>One term per line. Empty = the built-in terms shown above.</Note>
      </Card>

      {msg ? <Banner tone="green">{msg}</Banner> : null}
      {Object.keys(err).length ? <Banner>Something above is wrong, check the fields in red.</Banner> : null}
      <Btn label="Save" kind="primary" disabled={busy} onPress={save} />

      <PackagesCard />
      <ContractTemplateCard />
      <ShotTemplatesCard />

      <AccountCard />
      {loggedIn && isOffice(role) ? (
        <Card>
          <Title size={22}>Team</Title>
          <Txt muted>Invite managers, crew and editors. Crew and editors never see money.</Txt>
          <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
            <Btn label="Team & roles" kind="primary" onPress={() => router.push('/team')} />
            <Btn label="Activity log" onPress={() => router.push('/activity')} />
            <Btn label="Booking pass" onPress={() => router.push('/passes')} />
          </View>
        </Card>
      ) : null}
      <CloudCard />

      <Card>
        <Title size={22}>Backup</Title>
        <Txt>
          Export all data to one file and keep it safe on WhatsApp/Drive/Email. If you lose or change your phone, this file brings
          everything back.
        </Txt>
        <View style={{ gap: 8 }}>
          <Btn label="Create & share backup file" kind="primary" onPress={doExport} />
          <Btn label="Restore from backup file" onPress={doImport} />
        </View>
      </Card>

      <Card>
        <Title size={22}>Reset</Title>
        <View style={{ gap: 8 }}>
          <Btn
            label="Clear all data"
            kind="danger"
            onPress={() =>
              confirm(
                `All bookings, crew, leads, packages and expenses will be deleted${loggedIn ? ' (from the cloud and other phones too)' : ''}. Settings and muhurat dates stay. Take a backup first!`,
                async () => {
                  await clearAll();
                  setMsg('All cleared. Now add your own data.');
                },
              )
            }
          />
          {loggedIn ? (
            <Note>Sample data is not available while logged in to the cloud (your real data is in the cloud).</Note>
          ) : (
            <Btn
              label="Load sample data"
              onPress={() =>
                confirm(
                  'Current data will be replaced with sample data.',
                  async () => {
                    await loadSample();
                    setMsg('Sample data loaded.');
                  },
                  'Yes, load sample',
                )
              }
            />
          )}
        </View>
      </Card>
    </Screen>
  );
}

/** Phone reminders on/off (this phone only). */
function ReminderCard() {
  const [on, setOn] = useState<boolean | null>(null);
  const [denied, setDenied] = useState(false);
  useEffect(() => {
    void remindersOn().then(setOn);
  }, []);
  if (Platform.OS === 'web' || on === null) return null;
  return (
    <Card>
      <Title size={22}>Reminders</Title>
      <ToggleRow
        label="Phone reminders: payment due/overdue (9:30 am), late delivery stages (10 am)"
        value={on}
        onChange={async (v) => {
          setOn(v);
          const ok = await setRemindersOn(v);
          setDenied(v && !ok);
        }}
      />
      {denied ? <Banner tone="gold">Notifications are blocked for Bayana. Allow them in the phone's Settings → Apps → Bayana.</Banner> : null}
      <Note>Tap a reminder to open WhatsApp with the message ready. Crew get a reminder at 7 pm before their shoot on their own phone.</Note>
    </Card>
  );
}
