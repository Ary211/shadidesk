/**
 * "Payment lo" (collect a payment) and Settings → Payments.
 * Online links go through Bayana's server (Edge Function): the phone never sends the amount and never holds
 * Razorpay secrets. UPI links are free and work without any setup except the studio's UPI ID.
 */
import * as Clipboard from 'expo-clipboard';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { rs } from '@/lib/money';
import { dueOf, gatewayFee, paymentLinkText } from '@/lib/payments';
import type { Booking, Milestone } from '@/lib/types';
import { isValidVpa, upiLink } from '@/lib/upi';
import { firstName } from '@/lib/whatsapp';
import {
  connectRazorpay,
  createPaymentLink,
  disconnectRazorpay,
  PaymentError,
  type PaymentStatus,
  paymentStatus,
  webhookUrl,
} from '@/services/payments';
import { cloudStudioId, useAuth } from '@/store/useAuth';
import { useStore } from '@/store/useStore';
import { openWhatsApp } from '@/utils/share';
import { confirm } from './Dialog';
import { Field } from './form';
import { Sheet, SheetActions } from './Sheet';
import { Banner, Btn, Card, Chip, Note, Title, Txt } from './ui';

type Target = { b: Booking; m: Milestone };

export function CollectSheet({
  target,
  onClose,
  onMarkPaid,
  onQr,
}: {
  target: Target | null;
  onClose: () => void;
  onMarkPaid: (t: Target) => void;
  onQr: (t: Target) => void;
}) {
  const { c } = useTheme();
  const settings = useStore((s) => s.data.settings);
  const sid = useAuth(() => cloudStudioId());
  const [status, setStatus] = useState<PaymentStatus | null | 'offline'>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    if (!target) return;
    setMsg('');
    setStatus(null);
    if (sid) paymentStatus(sid).then(setStatus, () => setStatus('offline'));
  }, [target, sid]);

  if (!target) return null;
  const due = dueOf(target.m);
  const fee = gatewayFee(due, settings.gatewayFee);
  const upiOk = isValidVpa(settings.upi);

  const sendUpi = () => {
    const link = upiLink({ vpa: settings.upi, payee: settings.studio, amount: due, note: `${target.m.label} - ${firstName(target.b.client)}` });
    void openWhatsApp(
      target.b.phone,
      paymentLinkText({ client: firstName(target.b.client), amount: due, label: target.m.label, link, studio: settings.studio }) +
        `\n(UPI ID: ${settings.upi.trim()})`,
    );
    onClose();
  };

  const sendRazorpay = async () => {
    setBusy(true);
    setMsg('');
    try {
      const r = await createPaymentLink(target.m.id);
      void openWhatsApp(
        target.b.phone,
        paymentLinkText({ client: firstName(target.b.client), amount: r.amount, label: target.m.label, link: r.short_url, studio: settings.studio }),
      );
      onClose();
    } catch (e) {
      setMsg(e instanceof PaymentError ? e.message : 'Could not create the link. Try again.');
    } finally {
      setBusy(false);
    }
  };

  const connected = status && status !== 'offline' && status.connected;
  return (
    <Sheet visible onClose={onClose} title="Payment lo">
      <Txt>
        {target.b.client} · {target.m.label} · <Txt w="bold">{rs(due)}</Txt>
        {due !== target.m.amount ? <Txt muted> (of {rs(target.m.amount)})</Txt> : null}
      </Txt>

      <Card>
        <Txt w="bold">UPI link (free)</Txt>
        <Note>Goes straight to your UPI ID. No fee. The client pays from any UPI app.</Note>
        {upiOk ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <Btn small kind="whatsapp" label="Send on WhatsApp" onPress={sendUpi} />
            <Btn small label="Show QR" onPress={() => onQr(target)} />
          </View>
        ) : (
          <Txt color={c.red} size={14}>Add your UPI ID in Settings first.</Txt>
        )}
      </Card>

      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <Txt w="bold">Card / Netbanking / UPI (Razorpay fee lagegi)</Txt>
          {connected && status.testMode ? <Chip tone="gold" label="TEST MODE" /> : null}
        </View>
        {!sid ? (
          <Note>Log in to your studio account to send Razorpay links.</Note>
        ) : status === null ? (
          <Note>Checking…</Note>
        ) : status === 'offline' ? (
          <Note>No internet. Razorpay links need internet.</Note>
        ) : !status.connected ? (
          <Note>Not connected. The owner can connect Razorpay in Settings → Payments.</Note>
        ) : (
          <>
            <Txt size={14}>
              Estimated fee ≈ {rs(fee.fee)} ({settings.gatewayFee}% + 18% GST). You get ≈ <Txt w="bold" size={14}>{rs(fee.youGet)}</Txt>.
            </Txt>
            <Btn small kind="whatsapp" label="Create link & send on WhatsApp" loading={busy} onPress={() => void sendRazorpay()} />
            <Note>When the client pays, this payment is marked paid by itself and a receipt number is given.</Note>
          </>
        )}
        {msg ? <Txt color={c.red} size={14}>{msg}</Txt> : null}
      </Card>

      <SheetActions>
        <Btn label="Close" onPress={onClose} />
        <Btn
          label="Cash / other: mark paid"
          kind="primary"
          onPress={() => {
            onClose();
            onMarkPaid(target);
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

/** Settings → Payments: Razorpay connect / status / disconnect + gateway fee estimate. */
export function PaymentsCard({ fee, onFee, feeError }: { fee: string; onFee: (v: string) => void; feeError?: string }) {
  const { c } = useTheme();
  const studio = useAuth((s) => (s.status === 'signedIn' ? s.studio : null));
  const sid = useAuth(() => cloudStudioId());
  const owner = studio?.role === 'owner';
  const [st, setSt] = useState<PaymentStatus | null | 'offline'>(null);
  const [form, setForm] = useState<{ keyId: string; secret: string; hook: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(() => {
    if (sid) paymentStatus(sid).then(setSt, () => setSt('offline'));
  }, [sid]);
  useEffect(load, [load]);

  const connect = async () => {
    if (!sid || !form) return;
    setBusy(true);
    setMsg('');
    try {
      await connectRazorpay(sid, form.keyId, form.secret, form.hook);
      setForm(null); // secrets leave the phone's memory
      setMsg('Connected ✓');
      load();
    } catch (e) {
      setMsg(e instanceof PaymentError ? e.message : 'Could not connect.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <Title size={22}>Payments</Title>
      <Field label="Online payment fee estimate (%)" keyboardType="decimal-pad" value={fee} onChangeText={onFee} error={feeError} />
      <Note>Shown before you send a Razorpay link (+18% GST on the fee). UPI links to your own UPI ID are free.</Note>

      {!sid ? (
        <Note>Log in to a studio account to take card / netbanking payments with Razorpay.</Note>
      ) : st === null ? (
        <Note>Checking Razorpay…</Note>
      ) : st === 'offline' ? (
        <Banner tone="gold">No internet. Payment settings need internet.</Banner>
      ) : st.connected ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Txt w="bold" color={c.green}>
              Razorpay connected ✓
            </Txt>
            {st.testMode ? <Chip tone="gold" label="TEST MODE" /> : null}
            <Txt size={14} muted>
              Key …{st.keyHint}
            </Txt>
          </View>
          {st.testMode ? <Note>Test keys: links work but no real money moves. Use live keys to take real payments.</Note> : null}
          {owner ? <WebhookHelp sid={sid} /> : null}
          {owner ? (
            <Btn
              small
              label="Disconnect"
              onPress={() =>
                confirm(
                  'Disconnect Razorpay? Links already sent stop updating here.',
                  async () => {
                    try {
                      await disconnectRazorpay(sid);
                      load();
                    } catch (e) {
                      setMsg(e instanceof PaymentError ? e.message : 'Could not disconnect.');
                    }
                  },
                  'Disconnect',
                )
              }
            />
          ) : null}
        </>
      ) : owner ? (
        form ? (
          <>
            <Note>Razorpay Dashboard → Account & Settings → API Keys. Money goes to YOUR Razorpay account.</Note>
            <Field label="Key ID" autoCapitalize="none" placeholder="rzp_live_..." value={form.keyId} onChangeText={(v) => setForm({ ...form, keyId: v })} />
            <Field label="Key Secret" autoCapitalize="none" secureTextEntry value={form.secret} onChangeText={(v) => setForm({ ...form, secret: v })} />
            <Field
              label="Webhook secret (you choose it in step 2 below)"
              autoCapitalize="none"
              secureTextEntry
              value={form.hook}
              onChangeText={(v) => setForm({ ...form, hook: v })}
            />
            <WebhookHelp sid={sid} />
            <SheetActions>
              <Btn label="Cancel" onPress={() => setForm(null)} />
              <Btn label="Connect" kind="primary" loading={busy} onPress={() => void connect()} />
            </SheetActions>
          </>
        ) : (
          <>
            <Txt>Not connected.</Txt>
            <Btn small kind="primary" label="Connect Razorpay" onPress={() => setForm({ keyId: '', secret: '', hook: '' })} />
          </>
        )
      ) : (
        <Note>Not connected. Only the studio owner can connect Razorpay.</Note>
      )}
      {msg ? <Txt size={14}>{msg}</Txt> : null}
    </Card>
  );
}

function WebhookHelp({ sid }: { sid: string }) {
  const url = webhookUrl(sid);
  return (
    <View style={{ gap: 4 }}>
      <Note>
        Razorpay → Settings → Webhooks → Add: paste this URL, type a secret (same as above), tick "payment_link.paid" and
        "payment.captured".
      </Note>
      <Txt size={13} selectable>
        {url}
      </Txt>
      <View style={{ alignItems: 'flex-start' }}>
        <Btn small label="Copy webhook URL" onPress={() => void Clipboard.setStringAsync(url)} />
      </View>
    </View>
  );
}
