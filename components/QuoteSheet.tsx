/**
 * "Quote banao": packages / custom items, discount, validity, events, payment terms, terms -> branded PDF.
 * Saved on the lead, so "Quote accepted" can turn it into a booking without typing anything again.
 */
import { ProfitEstimate } from './ProfitEstimate';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { addDays, todayYMD } from '@/lib/dates';
import { parseAmount, parsePositiveAmount, rs } from '@/lib/money';
import { peak, suggestedPrice } from '@/lib/peak';
import { quoteHtml } from '@/lib/pdf';
import {
  checkQuote,
  eventTypesFromText,
  itemFromPackage,
  MAX_QUOTE_EVENTS,
  MAX_QUOTE_ITEMS,
  newQuote,
  quoteTotal,
  splitTerms,
  subtotalOf,
  type QuoteError,
} from '@/lib/quotes';
import { type EventType, EVENT_TYPES, type Lead, type Package, type Quote, SPLIT_KEYS, type SplitKey } from '@/lib/types';
import { newId } from '@/db';
import * as A from '@/store/actions';
import { useMuhurat } from '@/store/useMuhurat';
import { useStore } from '@/store/useStore';
import { sharePdf } from '@/utils/pdf';
import { acceptanceProof, acceptLink, latestQuoteContract, newContract, quoteTermsText } from '@/lib/contract';
import { fmtDoc } from '@/lib/dates';
import { firstName } from '@/lib/whatsapp';
import { cloudKeys, CONTRACT_PAGE_URL } from '@/services/cloud';
import { useAuth } from '@/store/useAuth';
import { useSync } from '@/store/useSync';
import { openWhatsApp } from '@/utils/share';
import { showDialog } from './Dialog';
import { ChipSelect, DateField, Field } from './form';
import { Sheet, SheetActions } from './Sheet';
import { Btn, Chip, Note, Txt } from './ui';

interface ItemForm {
  name: string;
  details: string;
  amount: string;
  packageId: string | null;
}

const toForm = (q: Quote): ItemForm[] => q.items.map((i) => ({ ...i, amount: i.amount ? String(i.amount) : '' }));

/** Share the quote PDF (and mark it sent / move the lead to "Quote sent"). */
export async function shareQuote(l: Lead, q: Quote): Promise<void> {
  const s = useStore.getState().data.settings;
  try {
    await sharePdf(quoteHtml({ settings: s, lead: l, quote: q }), `Quote-${l.name}`, 'Send quote');
    await A.markQuoteSent(q, l);
  } catch (e) {
    showDialog({
      title: 'Could not create quote',
      message: e instanceof Error ? e.message : String(e),
      buttons: [{ label: 'OK', kind: 'primary' }],
    });
  }
}

/** Can this studio send online accept links? (cloud login + the accept page address set) */
export const canSendTermsLink = () => {
  const a = useAuth.getState();
  return a.status === 'signedIn' && !!a.studio && !!CONTRACT_PAGE_URL;
};

/**
 * "Terms link": the client opens it, reads the quote's total, payment terms and terms, types their name and
 * taps "I accept". The server stores name, time, IP and device. Same link until the terms change.
 */
export async function sendQuoteTerms(l: Lead, q: Quote): Promise<void> {
  const d = useStore.getState().data;
  const terms = quoteTermsText(d.settings.studio, l.name, rs(quoteTotal(q)), splitTerms(q.split), q.terms, fmtDoc(q.validUntil));
  const old = latestQuoteContract(d.contracts, q.id);
  let k = old && (old.acceptedAt || old.terms === terms) ? old : null;
  if (!k) {
    k = newContract(newId(), terms, { bookingId: q.bookingId, quoteId: q.id }, new Date().toISOString());
    if (!(await A.saveContract(k))) return;
  }
  if (k.acceptedAt) {
    showDialog({ title: 'Already accepted', message: acceptanceProof(k), buttons: [{ label: 'OK', kind: 'primary' }] });
    return;
  }
  const { url, key } = cloudKeys();
  await useSync
    .getState()
    .syncNow()
    .catch(() => undefined); // the page reads it from the cloud: upload now
  await openWhatsApp(
    l.phone,
    `Namaste ${firstName(l.name)} ji, ${d.settings.studio} ka quotation aur terms. Padh ke apna naam likh ke "I accept" dabaiye:\n${acceptLink(CONTRACT_PAGE_URL, url, key, k.id)}`,
  );
}

export function QuoteSheet({ lead, quote, onClose }: { lead: Lead | null; quote: Quote | null; onClose: () => void }) {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const cityBusy = useMuhurat((s) => s.cityBusy);
  const [q, setQ] = useState<Quote | null>(null);
  const [items, setItems] = useState<ItemForm[]>([]);
  const [discount, setDiscount] = useState('');
  const [err, setErr] = useState<QuoteError | null>(null);
  const [busy, setBusy] = useState(false);

  // Fresh form each time it opens: the existing quote, or a new one from the lead.
  useEffect(() => {
    if (!lead) return;
    const base = quote ?? newQuote(lead, data.settings, data.packages, todayYMD(), newId);
    setQ(base);
    setItems(toForm(base));
    setDiscount(base.discount ? String(base.discount) : '');
    setErr(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead?.id, quote?.id]);

  const built: Quote | null = useMemo(
    () =>
      q && {
        ...q,
        items: items.map((i) => ({
          name: i.name.trim(),
          details: i.details.trim(),
          amount: parsePositiveAmount(i.amount) ?? 0,
          packageId: i.packageId,
        })),
        discount: parseAmount(discount) ?? -1,
      },
    [q, items, discount],
  );

  const firstDate = q?.events.map((e) => e.date).sort()[0];
  const pk = firstDate ? peak(data, firstDate, cityBusy) : null;

  if (!lead || !q || !built)
    return (
      <Sheet visible={false} onClose={onClose} title="">
        {null}
      </Sheet>
    );

  // Adding a package also adds its default events (on the first event's date) that the quote doesn't have yet.
  const addPackage = (p: Package) => {
    setItems((x) => [...x, { ...itemFromPackage(p), amount: String(p.price) }]);
    const have = new Set(q.events.map((e) => e.type));
    const d = firstDate ?? addDays(todayYMD(), 30);
    const extra = eventTypesFromText(p.events).filter((t) => !have.has(t));
    if (extra.length) setQ({ ...q, events: [...q.events, ...extra.map((type) => ({ type, date: d }))].slice(0, MAX_QUOTE_EVENTS) });
  };
  const setItem = (i: number, p: Partial<ItemForm>) => setItems((x) => x.map((it, j) => (j === i ? { ...it, ...p } : it)));
  const setEv = (i: number, p: Partial<{ type: EventType; date: string }>) =>
    setQ((x) => x && { ...x, events: x.events.map((e, j) => (j === i ? { ...e, ...p } : e)) });
  const sub = subtotalOf(built.items);
  const total = quoteTotal({ items: built.items, discount: Math.max(0, built.discount) });

  const save = async (share: boolean) => {
    const e = checkQuote(built, todayYMD());
    setErr(e);
    if (e) return;
    setBusy(true);
    const ok = await A.saveQuote(built);
    setBusy(false);
    if (!ok) return;
    onClose();
    if (share) await shareQuote(lead, built);
  };

  const errFor = (f: QuoteError['field']) => (err?.field === f ? err.message : undefined);

  return (
    <Sheet visible={!!lead} onClose={onClose} title={`Quote for ${lead.name}`}>
      {data.packages.length ? (
        <View style={{ gap: 6 }}>
          <Txt w="semibold">Add a package</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {data.packages.map((p) => (
              <Btn
                key={p.id}
                small
                label={`+ ${p.name} · ${rs(p.price)}`}
                disabled={items.length >= MAX_QUOTE_ITEMS}
                onPress={() => addPackage(p)}
              />
            ))}
          </View>
        </View>
      ) : (
        <Note>Tip: add packages in More → Settings → Packages to fill quotes in one tap.</Note>
      )}

      {items.map((it, i) => (
        <View key={i} style={{ gap: 8, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 10 }}>
          <Field
            label={`Item ${i + 1}`}
            value={it.name}
            onChangeText={(v) => setItem(i, { name: v })}
            placeholder="Gold package / Extra album"
          />
          <Field
            label="Inclusions (one per line)"
            multiline
            value={it.details}
            onChangeText={(v) => setItem(i, { details: v })}
            style={{ minHeight: 70 }}
          />
          <Field label="Price (₹)" keyboardType="number-pad" value={it.amount} onChangeText={(v) => setItem(i, { amount: v })} />
          <View style={{ alignItems: 'flex-start' }}>
            <Btn small kind="ghost" label="Remove item" onPress={() => setItems((x) => x.filter((_, j) => j !== i))} />
          </View>
        </View>
      ))}
      {errFor('items') ? <Txt color={c.red}>{errFor('items')}</Txt> : null}
      {items.length < MAX_QUOTE_ITEMS ? (
        <View style={{ alignItems: 'flex-start' }}>
          <Btn
            small
            label="+ Custom item"
            onPress={() => setItems((x) => [...x, { name: '', details: '', amount: '', packageId: null }])}
          />
        </View>
      ) : null}

      {pk?.isPeak && items.some((i) => i.packageId) ? (
        <View style={{ backgroundColor: c.goldBg, borderRadius: 12, padding: 12, gap: 8 }}>
          <Txt w="semibold" color={c.goldText}>
            {pk.muh ? 'Muhurat' : 'Peak'} date: suggested +{pk.markup}% on package prices.
          </Txt>
          <View style={{ alignItems: 'flex-start' }}>
            <Btn
              small
              label="Use peak prices"
              onPress={() =>
                setItems((x) =>
                  x.map((it) => {
                    const p = data.packages.find((pp) => pp.id === it.packageId);
                    return p ? { ...it, amount: String(suggestedPrice(p.price, pk.markup)) } : it;
                  }),
                )
              }
            />
          </View>
        </View>
      ) : null}

      <Field
        label="Discount (₹)"
        keyboardType="number-pad"
        value={discount}
        onChangeText={setDiscount}
        error={errFor('discount')}
        placeholder="0"
      />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Txt muted>{built.discount > 0 ? `${rs(sub)} − ${rs(built.discount)}` : 'Total'}</Txt>
        <Txt w="bold" size={22}>
          {rs(total)}
        </Txt>
      </View>
      <ProfitEstimate price={total} events={q.events.length} packageId={built.items.find((i) => i.packageId)?.packageId ?? null} />

      <DateField label="Valid till" value={q.validUntil} onChange={(v) => setQ({ ...q, validUntil: v })} error={errFor('validUntil')} />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {[7, 15, 30].map((d) => (
          <Btn key={d} small kind="ghost" label={`${d} days`} onPress={() => setQ({ ...q, validUntil: addDays(todayYMD(), d) })} />
        ))}
      </View>

      <Txt w="semibold">Events</Txt>
      {q.events.map((e, i) => (
        <View key={i} style={{ gap: 8, borderWidth: 1, borderColor: c.line, borderRadius: 12, padding: 10 }}>
          <ChipSelect<EventType> options={EVENT_TYPES} value={e.type} onChange={(v) => setEv(i, { type: v })} scroll />
          <DateField label="Date" value={e.date} onChange={(v) => setEv(i, { date: v })} />
          {q.events.length > 1 ? (
            <View style={{ alignItems: 'flex-start' }}>
              <Btn small kind="ghost" label="Remove event" onPress={() => setQ({ ...q, events: q.events.filter((_, j) => j !== i) })} />
            </View>
          ) : null}
        </View>
      ))}
      {errFor('events') ? <Txt color={c.red}>{errFor('events')}</Txt> : null}
      {q.events.length < MAX_QUOTE_EVENTS ? (
        <View style={{ alignItems: 'flex-start' }}>
          <Btn
            small
            label="+ Add event"
            onPress={() =>
              setQ({
                ...q,
                events: [...q.events, { type: 'Wedding', date: q.events[q.events.length - 1]?.date ?? addDays(todayYMD(), 30) }],
              })
            }
          />
        </View>
      ) : null}

      <ChipSelect<SplitKey> label="Payment terms" options={SPLIT_KEYS} value={q.split} onChange={(v) => setQ({ ...q, split: v })} />
      <Note>{splitTerms(q.split)}</Note>
      <Field
        label="Terms (one per line)"
        multiline
        value={q.terms}
        onChangeText={(v) => setQ({ ...q, terms: v })}
        style={{ minHeight: 110 }}
      />

      {q.status !== 'draft' ? (
        <Chip tone={q.status === 'accepted' ? 'green' : 'gold'} label={q.status === 'accepted' ? 'Accepted' : 'Sent'} />
      ) : null}
      <SheetActions>
        <Btn label="Save" disabled={busy} onPress={() => void save(false)} />
        <Btn label="Save & share PDF" kind="primary" disabled={busy} onPress={() => void save(true)} />
      </SheetActions>
    </Sheet>
  );
}
