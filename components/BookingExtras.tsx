/** Phase 6 parts of the booking screen: GST + invoice, payment QR, expenses/profit, review request. */
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useTheme } from '@/hooks/useTheme';
import { baakiAmount, msOf } from '@/lib/calc';
import { fmtShort, isValidYMD, todayYMD } from '@/lib/dates';
import { gstBreakup } from '@/lib/gst';
import { parsePositiveAmount, rs } from '@/lib/money';
import { invoiceHtml, paymentRequestHtml, type PayInfo } from '@/lib/pdf';
import { qrMatrix, qrPath } from '@/lib/qr';
import { bookingProfit, reviewText } from '@/lib/reports';
import { type Booking, EXPENSE_CATEGORIES, type ExpenseCategory, type Milestone } from '@/lib/types';
import { paymentProvider } from '@/lib/upi';
import * as A from '@/store/actions';
import { useStore } from '@/store/useStore';
import { sharePdf } from '@/utils/pdf';
import { openWhatsApp } from '@/utils/share';
import { confirm, showDialog } from './Dialog';
import { Row } from './domain';
import { ChipSelect, DateField, Field, ToggleRow } from './form';
import { Sheet, SheetActions } from './Sheet';
import { Btn, Card, Kpi, Note, Title, Txt } from './ui';

const oops = (title: string, e: unknown) =>
  showDialog({ title, message: e instanceof Error ? e.message : String(e), buttons: [{ label: 'Theek hai', kind: 'primary' }] });

async function payInfo(amount: number, note: string): Promise<PayInfo | null> {
  const s = useStore.getState().data.settings;
  return paymentProvider(s).create({ amount, note });
}

/* ---------- invoice ---------- */

export async function makeInvoice(b: Booking): Promise<void> {
  const no = await A.ensureInvoiceNo(b.id);
  if (!no) return;
  const data = useStore.getState().data;
  const fresh = data.bookings.find((x) => x.id === b.id) ?? b;
  try {
    const baaki = baakiAmount(fresh.total, msOf(data, fresh.id));
    const pay = baaki > 0 ? await payInfo(baaki, `${no} baaki`) : null;
    await sharePdf(invoiceHtml({ data, booking: fresh, invoiceNo: no, date: todayYMD(), pay }), `Invoice-${no}`, 'Invoice bhejo');
  } catch (e) {
    oops('Invoice nahi bana', e);
  }
}

/* ---------- GST card ---------- */

const RATES = ['0', '5', '12', '18', '28'] as const;

export function GstCard({ b }: { b: Booking }) {
  const { c } = useTheme();
  const settings = useStore((s) => s.data.settings);
  const g = gstBreakup(b.total, b.gstRate, b.igst);
  return (
    <Card>
      <Title size={24}>Invoice</Title>
      <ToggleRow
        label="GST lagao (total mein GST shamil hai)"
        value={b.gst}
        onChange={(x) => void A.setGst(b.id, x ? { gst: true, gstRate: b.gstRate || settings.gstRate } : { gst: false })}
      />
      {b.gst ? (
        <>
          {!settings.gstin ? <Txt color={c.red}>Studio mein GSTIN nahi daala. Tax invoice ke liye GSTIN zaroori hai.</Txt> : null}
          <ChipSelect
            label="GST %"
            options={RATES}
            value={(RATES as readonly string[]).includes(String(b.gstRate)) ? (String(b.gstRate) as (typeof RATES)[number]) : null}
            render={(r) => r + '%'}
            onChange={(r) => void A.setGst(b.id, { gstRate: Number(r) })}
          />
          <ToggleRow label="Client doosre state ka hai (IGST)" value={b.igst} onChange={(x) => void A.setGst(b.id, { igst: x })} />
          <View style={{ gap: 2 }}>
            <Line k="Taxable value" v={rs(g.taxable)} />
            {b.igst ? (
              <Line k={`IGST ${g.rate}%`} v={rs(g.igst)} />
            ) : (
              <>
                <Line k={`CGST ${g.rate / 2}%`} v={rs(g.cgst)} />
                <Line k={`SGST ${g.rate / 2}%`} v={rs(g.sgst)} />
              </>
            )}
            <Line k="Total (client dega)" v={rs(g.total)} bold />
          </View>
        </>
      ) : (
        <Note>GST off: simple invoice banega, tax nahi dikhega.</Note>
      )}
      {b.invoiceNo ? (
        <Note>Invoice number: {b.invoiceNo} (yeh hamesha same rahega)</Note>
      ) : (
        <Note>Pehli baar banane pe agla invoice number lagega.</Note>
      )}
      <Btn label="📄 Invoice banao (PDF)" kind="primary" onPress={() => void makeInvoice(b)} />
    </Card>
  );
}

function Line({ k, v, bold }: { k: string; v: string; bold?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
      <Txt w={bold ? 'bold' : 'regular'}>{k}</Txt>
      <Txt w={bold ? 'bold' : 'semibold'}>{v}</Txt>
    </View>
  );
}

/* ---------- payment QR ---------- */

export function QrCode({ text, size = 220 }: { text: string; size?: number }) {
  const { d, size: n } = useMemo(() => qrPath(qrMatrix(text)), [text]);
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} accessibilityLabel="UPI QR code">
      <Rect width={n} height={n} fill="#fff" />
      <Path d={d} fill="#000" />
    </Svg>
  );
}

/** Show a UPI QR for one milestone: client can scan it right there, or get it as a PDF on WhatsApp. */
export function QrSheet({ target, onClose }: { target: { b: Booking; m: Milestone } | null; onClose: () => void }) {
  const { c } = useTheme();
  const settings = useStore((s) => s.data.settings);
  const [pay, setPay] = useState<PayInfo | null | 'loading'>('loading');
  useEffect(() => {
    if (!target) return;
    setPay('loading');
    void payInfo(target.m.amount, `${target.m.label} - ${target.b.client}`).then(setPay);
  }, [target]);
  return (
    <Sheet visible={!!target} onClose={onClose} title="Payment QR">
      {target ? (
        <>
          <Txt>
            {target.b.client} · {target.m.label} · <Txt w="bold">{rs(target.m.amount)}</Txt>
          </Txt>
          {pay === 'loading' ? null : pay ? (
            <>
              <View
                style={{
                  alignItems: 'center',
                  padding: 12,
                  backgroundColor: '#fff',
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: c.line,
                }}
              >
                <QrCode text={pay.url} />
              </View>
              <Note>Client kisi bhi UPI app (GPay, PhonePe, Paytm) se scan kare. Amount pehle se bhara hoga. {pay.label}</Note>
              <SheetActions>
                <Btn label="Band karo" onPress={onClose} />
                <Btn
                  label="PDF WhatsApp pe bhejo"
                  kind="whatsapp"
                  onPress={() =>
                    void sharePdf(
                      paymentRequestHtml(
                        settings,
                        { client: target.b.client, label: target.m.label, amount: target.m.amount, due: target.m.due },
                        pay,
                      ),
                      `Payment-${target.b.client}-${target.m.label}`,
                      'QR bhejo',
                    ).catch((e) => oops('PDF nahi bana', e))
                  }
                />
              </SheetActions>
            </>
          ) : (
            <>
              <Txt color={c.red}>Studio settings mein sahi UPI ID daalo (jaise studio@okaxis), tabhi QR banega.</Txt>
              <SheetActions>
                <Btn label="Theek hai" kind="primary" onPress={onClose} />
              </SheetActions>
            </>
          )}
        </>
      ) : null}
    </Sheet>
  );
}

/* ---------- expenses + profit ---------- */

export function ExpensesCard({ b }: { b: Booking }) {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const [add, setAdd] = useState(false);
  const exps = data.expenses.filter((x) => x.bookingId === b.id);
  const pays = data.payouts.filter((x) => x.bookingId === b.id);
  const p = bookingProfit(data, b);
  const crewName = (id: string) => data.crew.find((x) => x.id === id)?.name ?? 'Crew';
  const rows = [
    ...exps.map((x) => ({ key: x.id, date: x.date, title: x.category, sub: x.note, amount: x.amount, del: () => A.deleteExpense(x.id) })),
    ...pays.map((x) => ({
      key: x.id,
      date: x.date,
      title: 'Crew payout',
      sub: crewName(x.crewId),
      amount: x.amount,
      del: () => A.deletePayout(x.id),
    })),
  ].sort((a, b2) => a.date.localeCompare(b2.date));
  return (
    <Card>
      <Title size={24}>Kharche aur profit</Title>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="Kharche" value={rs(p.cost)} accent={c.red} />
        <Kpi label={`Profit (${p.margin}%)`} value={rs(p.profit)} color={p.profit < 0 ? c.red : c.green} accent={c.green} />
      </View>
      {rows.length === 0 ? <Txt muted>Abhi koi kharcha nahi. Freelancer, travel, album/lab, rent sab yahan daalo.</Txt> : null}
      {rows.map((r, i) => (
        <Row
          key={r.key}
          last={i === rows.length - 1}
          right={<Txt w="bold">{rs(r.amount)}</Txt>}
          actions={
            <Btn
              small
              kind="ghost"
              label="Hatao"
              accessibilityLabel={`${r.title} ${rs(r.amount)} hatao`}
              onPress={() => confirm(`${r.title} ${rs(r.amount)} hatana hai?`, r.del)}
            />
          }
        >
          <Txt w="semibold">{r.title}</Txt>
          <Txt size={14} muted>
            {fmtShort(r.date)}
            {r.sub ? ' · ' + r.sub : ''}
          </Txt>
        </Row>
      ))}
      <Btn label="+ Kharcha" onPress={() => setAdd(true)} />
      <Note>Crew tab mein payout dete waqt yeh booking chuno, to woh bhi yahan kharche mein judega.</Note>
      <ExpenseSheet visible={add} bookingId={b.id} onClose={() => setAdd(false)} />
    </Card>
  );
}

function ExpenseSheet({ visible, bookingId, onClose }: { visible: boolean; bookingId: string; onClose: () => void }) {
  const [category, setCategory] = useState<ExpenseCategory>('Travel');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayYMD());
  const [note, setNote] = useState('');
  const [err, setErr] = useState<{ amount?: string; date?: string }>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (visible) {
      setAmount('');
      setNote('');
      setDate(todayYMD());
      setErr({});
    }
  }, [visible]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Naya kharcha">
      <ChipSelect label="Kis cheez ka" options={EXPENSE_CATEGORIES} value={category} onChange={setCategory} />
      <Field label="Amount (₹)" keyboardType="number-pad" value={amount} onChangeText={setAmount} error={err.amount} />
      <DateField label="Date" value={date} onChange={setDate} error={err.date} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="Jaise: Amritsar travel" />
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label="Save karo"
          kind="primary"
          disabled={busy}
          onPress={async () => {
            const a = parsePositiveAmount(amount);
            const e: typeof err = {};
            if (a === null) e.amount = 'Amount 0 se zyada';
            if (!isValidYMD(date)) e.date = 'Sahi date chuno';
            setErr(e);
            if (Object.keys(e).length) return;
            setBusy(true);
            const ok = await A.saveExpense({ bookingId, category, amount: a!, date, note: note.trim() });
            setBusy(false);
            if (ok) onClose();
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

/* ---------- review ---------- */

export function askReview(b: Booking) {
  const s = useStore.getState().data.settings;
  if (!s.reviewLink.trim()) {
    showDialog({
      title: 'Review link nahi hai',
      message:
        'Studio settings mein apna Google review link daalo (Google Business Profile → "Ask for reviews"). Phir yeh button seedha WhatsApp kholega.',
      buttons: [{ label: 'Theek hai', kind: 'primary' }],
    });
    return;
  }
  void openWhatsApp(b.phone, reviewText(s, b));
}
