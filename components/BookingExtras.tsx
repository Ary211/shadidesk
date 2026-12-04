/** Phase 6 parts of the booking screen: GST + invoice, payment QR, expenses/profit, review request. */
import { dueOf } from '@/lib/payments';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { useTheme } from '@/hooks/useTheme';
import { baakiAmount, msOf } from '@/lib/calc';
import { fmtShort, isValidYMD, todayYMD } from '@/lib/dates';
import { gstBreakup, INVOICE_TITLE, invoiceKind, isInterState, isValidGstin, stateFromGstin, stateLabel } from '@/lib/gst';
import { parsePositiveAmount, rs } from '@/lib/money';
import { invoiceHtml, paymentRequestHtml, receiptHtml, type PayInfo } from '@/lib/pdf';
import { receiptView } from '@/lib/receipt';
import { qrMatrix, qrPath } from '@/lib/qr';
import { reviewText } from '@/lib/reports';
import { profitCard } from '@/lib/profit';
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
import { StatePicker } from './StatePicker';
import { Banner, Btn, Card, Kpi, Note, Title, Txt } from './ui';

const oops = (title: string, e: unknown) =>
  showDialog({ title, message: e instanceof Error ? e.message : String(e), buttons: [{ label: 'OK', kind: 'primary' }] });

async function payInfo(amount: number, note: string): Promise<PayInfo | null> {
  const s = useStore.getState().data.settings;
  return paymentProvider(s).create({ amount, note });
}

/* ---------- invoice ---------- */

export async function makeInvoice(b: Booking): Promise<void> {
  let no: string | null;
  try {
    no = await A.ensureInvoiceNo(b.id);
  } catch (e) {
    return oops('Could not create invoice', e);
  }
  if (!no) return;
  const data = useStore.getState().data;
  const fresh = data.bookings.find((x) => x.id === b.id) ?? b;
  try {
    const baaki = baakiAmount(fresh.total, msOf(data, fresh.id));
    const pay = baaki > 0 ? await payInfo(baaki, `${no} balance`) : null;
    const title = INVOICE_TITLE[invoiceKind(data.settings.gstin, fresh.gst)];
    await sharePdf(
      invoiceHtml({ data, booking: fresh, invoiceNo: no, date: todayYMD(), pay }),
      `${title.replace(/ /g, '-')}-${no.replace(/\//g, '-')}`,
      `Send ${title.toLowerCase()}`,
    );
  } catch (e) {
    oops('Could not create invoice', e);
  }
}

/* ---------- receipt PDF ---------- */

export async function makeReceiptPdf(b: Booking): Promise<void> {
  if (!(await A.ensureReceiptNos(b.id))) return;
  const data = useStore.getState().data;
  const fresh = data.bookings.find((x) => x.id === b.id) ?? b;
  try {
    const v = receiptView(data, fresh, todayYMD());
    const pay = v.balance > 0 ? await payInfo(v.balance, `${v.no || 'Receipt'} balance`) : null;
    await sharePdf(receiptHtml(data.settings, v, pay), `Receipt-${v.no || fresh.client}`, 'Send receipt');
  } catch (e) {
    oops('Could not create receipt', e);
  }
}

/* ---------- GST card ---------- */

const RATES = ['0', '5', '12', '18', '28'] as const;

export function GstCard({ b }: { b: Booking }) {
  const { c } = useTheme();
  const settings = useStore((s) => s.data.settings);
  const [edit, setEdit] = useState(false);
  const kind = invoiceKind(settings.gstin, b.gst);
  const inter = isInterState(settings.state, b);
  const g = gstBreakup(b.total, b.gstRate, inter);
  const clientBits = [
    b.clientGstin && `GSTIN ${b.clientGstin}`,
    b.clientState && stateLabel(b.clientState),
    b.clientAddress && 'address added',
  ].filter(Boolean);
  return (
    <Card>
      <Title size={24}>Invoice</Title>
      {settings.gstin ? (
        <ToggleRow
          label="Charge GST (total includes GST)"
          value={b.gst}
          onChange={(x) => void A.setGst(b.id, x ? { gst: true, gstRate: b.gstRate || settings.gstRate } : { gst: false })}
        />
      ) : (
        <Note>No GSTIN in Settings, so this goes out as a plain Bill (no GST). Add your GSTIN in More → Settings for tax invoices.</Note>
      )}
      {kind === 'tax' ? (
        <>
          <ChipSelect
            label="GST %"
            options={RATES}
            value={(RATES as readonly string[]).includes(String(b.gstRate)) ? (String(b.gstRate) as (typeof RATES)[number]) : null}
            render={(r) => r + '%'}
            onChange={(r) => void A.setGst(b.id, { gstRate: Number(r) })}
          />
          {!settings.state ? <Txt color={c.red}>Set your studio state in Settings so IGST / CGST+SGST is picked correctly.</Txt> : null}
          {!b.clientState ? (
            <ToggleRow label="Client is in another state (IGST)" value={b.igst} onChange={(x) => void A.setGst(b.id, { igst: x })} />
          ) : null}
          <View style={{ gap: 2 }}>
            <Line k="Taxable value" v={rs(g.taxable)} />
            {inter ? (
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
      ) : kind === 'supply' ? (
        <Note>GST off for this booking: a Bill of Supply without tax (composition scheme / exempt).</Note>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <Txt size={14} muted style={{ flex: 1 }}>
          Client: {clientBits.length ? clientBits.join(' · ') : 'no GSTIN / address (fine for a family)'}
        </Txt>
        <Btn small label="Edit" onPress={() => setEdit(true)} />
      </View>
      {b.invoiceNo ? (
        <Note>Number: {b.invoiceNo} (this never changes)</Note>
      ) : (
        <Note>The next number in the series ({INVOICE_TITLE[kind]}) is given the first time you create it.</Note>
      )}
      <Btn label={`📄 Create ${INVOICE_TITLE[kind].toLowerCase()} (PDF)`} kind="primary" onPress={() => void makeInvoice(b)} />
      <ClientTaxSheet b={b} visible={edit} onClose={() => setEdit(false)} />
    </Card>
  );
}

/** Client's GSTIN (B2B), state (place of supply) and address for the invoice. */
function ClientTaxSheet({ b, visible, onClose }: { b: Booking; visible: boolean; onClose: () => void }) {
  const [gstin, setGstin] = useState(b.clientGstin);
  const [state, setState] = useState(b.clientState);
  const [address, setAddress] = useState(b.clientAddress);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (visible) {
      setGstin(b.clientGstin);
      setState(b.clientState);
      setAddress(b.clientAddress);
      setErr('');
    }
  }, [visible, b]);
  const save = async () => {
    const g = gstin.trim().toUpperCase();
    if (g && !isValidGstin(g)) return setErr('15 character GSTIN (like 07ABCDE1234F1Z5)');
    const fromG = stateFromGstin(g);
    if (fromG && state && fromG !== state) return setErr(`This GSTIN is from ${stateLabel(fromG)}`);
    if (address.trim().length > 500) return setErr('Address is too long');
    if (await A.setGst(b.id, { clientGstin: g, clientState: state || fromG, clientAddress: address.trim() })) onClose();
  };
  return (
    <Sheet visible={visible} onClose={onClose} title="Client details for the invoice">
      <Field
        label="Client GSTIN (only for a business client)"
        autoCapitalize="characters"
        maxLength={15}
        value={gstin}
        onChangeText={(v) => {
          setGstin(v);
          setErr('');
          const st = stateFromGstin(v);
          if (st) setState(st);
        }}
        error={err}
        placeholder="07ABCDE1234F1Z5"
      />
      <StatePicker label="Client state (place of supply)" value={state} onChange={setState} emptyText="Same as studio" />
      <Field label="Client address" multiline value={address} onChangeText={setAddress} style={{ minHeight: 70 }} />
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn label="Save" kind="primary" onPress={() => void save()} />
      </SheetActions>
    </Sheet>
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
  const { c } = useTheme();
  const { d, size: n } = useMemo(() => qrPath(qrMatrix(text)), [text]);
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} accessibilityLabel="UPI QR code">
      <Rect width={n} height={n} fill={c.qrBg} />
      <Path d={d} fill={c.qrInk} />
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
    void payInfo(dueOf(target.m), `${target.m.label} - ${target.b.client}`).then(setPay);
  }, [target]);
  return (
    <Sheet visible={!!target} onClose={onClose} title="Payment QR">
      {target ? (
        <>
          <Txt>
            {target.b.client} · {target.m.label} · <Txt w="bold">{rs(dueOf(target.m))}</Txt>
          </Txt>
          {pay === 'loading' ? null : pay ? (
            <>
              <View
                style={{
                  alignItems: 'center',
                  padding: 12,
                  backgroundColor: c.qrBg,
                  borderRadius: 12,
                  borderWidth: 1,
                  borderColor: c.line,
                }}
              >
                <QrCode text={pay.url} />
              </View>
              <Note>The client can scan with any UPI app (GPay, PhonePe, Paytm). The amount is pre-filled. {pay.label}</Note>
              <SheetActions>
                <Btn label="Close" onPress={onClose} />
                <Btn
                  label="Send PDF on WhatsApp"
                  kind="whatsapp"
                  onPress={() =>
                    void sharePdf(
                      paymentRequestHtml(
                        settings,
                        { client: target.b.client, label: target.m.label, amount: dueOf(target.m), due: target.m.due },
                        pay,
                      ),
                      `Payment-${target.b.client}-${target.m.label}`,
                      'Send QR',
                    ).catch((e) => oops('Could not create PDF', e))
                  }
                />
              </SheetActions>
            </>
          ) : (
            <>
              <Txt color={c.red}>Enter a valid UPI ID in Studio settings (e.g. studio@okaxis) to create a QR.</Txt>
              <SheetActions>
                <Btn label="OK" kind="primary" onPress={onClose} />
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
  const pc = profitCard(data, b);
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
      <Title size={24}>Expenses & profit</Title>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
        <Kpi label="Received so far" value={rs(pc.received)} accent={c.green} />
        <Kpi label="Costs so far" value={rs(pc.costsSoFar)} accent={c.red} />
        <Kpi
          label={`Expected profit (${pc.expectedPct}%)`}
          value={rs(pc.expectedProfit)}
          color={pc.low || pc.expectedProfit < 0 ? c.red : c.green}
          accent={pc.low ? c.red : c.green}
        />
      </View>
      {pc.expectedCost > pc.costsSoFar ? (
        <Txt size={13} muted>
          Expected costs {rs(pc.expectedCost)}: includes assigned crew not paid yet and the package's album/other costs.
        </Txt>
      ) : null}
      {pc.low ? (
        <Banner>
          Profit only {pc.expectedPct}% on {rs(pc.revenue)} — below your {data.settings.profitWarnPct}% limit. Check costs or the price.
        </Banner>
      ) : null}
      {rows.length === 0 ? <Txt muted>No expenses yet. Add freelancers, travel, album/lab, rent here.</Txt> : null}
      {rows.map((r, i) => (
        <Row
          key={r.key}
          last={i === rows.length - 1}
          right={<Txt w="bold">{rs(r.amount)}</Txt>}
          actions={
            <Btn
              small
              kind="ghost"
              label="Delete"
              accessibilityLabel={`Delete ${r.title} ${rs(r.amount)}`}
              onPress={() => confirm(`Delete ${r.title} ${rs(r.amount)}?`, r.del)}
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
      <Btn label="+ Expense" onPress={() => setAdd(true)} />
      <Note>When paying crew in the Crew tab, pick this booking and it will be added to these expenses.</Note>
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
    <Sheet visible={visible} onClose={onClose} title="New expense">
      <ChipSelect label="Category" options={EXPENSE_CATEGORIES} value={category} onChange={setCategory} />
      <Field label="Amount (₹)" keyboardType="number-pad" value={amount} onChangeText={setAmount} error={err.amount} />
      <DateField label="Date" value={date} onChange={setDate} error={err.date} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} placeholder="e.g. Amritsar travel" />
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label="Save"
          kind="primary"
          disabled={busy}
          onPress={async () => {
            const a = parsePositiveAmount(amount);
            const e: typeof err = {};
            if (a === null) e.amount = 'Amount must be more than 0';
            if (!isValidYMD(date)) e.date = 'Pick a valid date';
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
      title: 'No review link',
      message:
        'Add your Google review link in Studio settings (Google Business Profile → "Ask for reviews"). Then this button opens WhatsApp directly.',
      buttons: [{ label: 'OK', kind: 'primary' }],
    });
    return;
  }
  void openWhatsApp(b.phone, reviewText(s, b));
}
