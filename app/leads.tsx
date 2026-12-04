import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { confirm, showDialog } from '@/components/Dialog';
import { openBooking } from '@/components/domain';
import { ChipSelect, DateField, Field } from '@/components/form';
import { PackagePicker } from '@/components/Packages';
import { Sheet, SheetActions } from '@/components/Sheet';
import { Btn, Chip, Screen, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { quoteText, validateLead, type Errors } from '@/lib/builders';
import { openLeads } from '@/lib/calc';
import { addDays, fmtShort, todayYMD } from '@/lib/dates';
import { parseAmount, rs } from '@/lib/money';
import { isExpired, latestQuote, quoteTotal } from '@/lib/quotes';
import { canSendTermsLink, QuoteSheet, sendQuoteTerms, shareQuote } from '@/components/QuoteSheet';
import { acceptanceProof, latestQuoteContract } from '@/lib/contract';
import { peak, suggestedPrice } from '@/lib/peak';
import { type Lead, LEAD_SOURCES, LEAD_STAGES, type Quote } from '@/lib/types';
import { normalizeIndianMobile } from '@/lib/whatsapp';
import * as A from '@/store/actions';
import { PassSheet, type PassPrefill } from '@/components/PassSheet';
import { HoldBox, HoldWarning } from '@/components/DateHold';
import { useAuth } from '@/store/useAuth';
import { useMuhurat } from '@/store/useMuhurat';
import { useStore } from '@/store/useStore';
import { openWhatsApp } from '@/utils/share';

export default function Leads() {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const { width } = useWindowDimensions();
  const [form, setForm] = useState<Lead | 'new' | null>(null);
  const colW = Math.min(360, Math.round(width * 0.82));

  const cols = useMemo(() => {
    const open = openLeads(data.leads);
    return LEAD_STAGES.map((name, i) => ({ name, i, leads: open.filter((l) => l.stage === i) }));
  }, [data.leads]);

  return (
    <Screen>
      <View style={{ gap: 8 }}>
        <View>
          <Txt muted>From inquiry to booking · {cols[2]?.leads.length ?? 0} confirmed · swipe sideways</Txt>
        </View>
        <Btn label="+ New lead" kind="primary" onPress={() => setForm('new')} />
      </View>

      <ScrollView
        horizontal
        snapToInterval={colW + 12}
        decelerationRate="fast"
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap: 12 }}
      >
        {cols.map((col) => (
          <View
            key={col.name}
            style={{ width: colW, backgroundColor: c.panel, borderRadius: 14, borderWidth: 1, borderColor: c.line, padding: 12, gap: 10 }}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Txt w="bold" size={17}>
                {col.name}
              </Txt>
              <Chip label={String(col.leads.length)} />
            </View>
            {col.leads.length === 0 ? (
              <Txt muted size={14}>
                Khaali
              </Txt>
            ) : (
              col.leads.map((l) => <LeadCard key={l.id} l={l} onEdit={() => setForm(l)} />)
            )}
          </View>
        ))}
      </ScrollView>

      <LeadSheet target={form} onClose={() => setForm(null)} />
    </Screen>
  );
}

function LeadCard({ l, onEdit }: { l: Lead; onEdit: () => void }) {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const cityBusy = useMuhurat((s) => s.cityBusy);
  const studioCity = useAuth((s) => s.studio?.city ?? '');
  const [pass, setPass] = useState<PassPrefill | null>(null);
  const p = peak(data, l.date, cityBusy);
  const i = l.stage;
  const pkg = data.packages.find((x) => x.id === l.packageId) ?? null;
  const q = latestQuote(data.quotes, l.id);
  const today = todayYMD();
  const [quoteOpen, setQuoteOpen] = useState<{ quote: Quote | null } | null>(null);
  const accept = (qq: Quote) =>
    showDialog({
      title: 'Quote accepted?',
      message: `This creates the booking: ${rs(quoteTotal(qq))}, ${qq.events.length} event${qq.events.length === 1 ? '' : 's'}, ${qq.split} payments.`,
      buttons: [
        { label: 'Not yet' },
        {
          label: 'Create booking',
          kind: 'primary',
          onPress: async () => {
            const id = await A.acceptQuote(l, qq);
            if (id) {
              router.navigate('/bookings');
              openBooking(id);
            }
          },
        },
      ],
    });
  return (
    <View style={{ backgroundColor: c.bg, borderRadius: 12, borderWidth: 1, borderColor: c.line, padding: 12, gap: 4 }}>
      <Pressable onPress={onEdit} accessibilityRole="button" accessibilityLabel={`${l.name} edit`} style={{ gap: 4 }}>
        <Txt w="bold">{l.name}</Txt>
        <Txt size={14} muted>
          {l.events} · {fmtShort(l.date)}
        </Txt>
        <Txt size={14} muted>
          {rs(l.budget)} · {l.source}
        </Txt>
        {pkg ? <Chip label={`📦 ${pkg.name}`} /> : null}
        {p.isPeak ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 2 }}>
            <Chip tone="gold" label={`${p.muh ? 'Muhurat' : '🔥 Peak date'} · +${p.markup}%`} />
            {l.budget > 0 ? <Txt w="bold">Peak quote {rs(suggestedPrice(l.budget, p.markup))}</Txt> : null}
          </View>
        ) : null}
      </Pressable>
      {q ? (
        <View style={{ backgroundColor: c.panel, borderRadius: 10, padding: 10, gap: 6, marginTop: 4 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <Txt w="bold">Quote {rs(quoteTotal(q))}</Txt>
            <Chip
              tone={q.status === 'accepted' ? 'green' : isExpired(q, today) ? 'red' : 'gold'}
              label={
                q.status === 'accepted'
                  ? 'Accepted'
                  : isExpired(q, today)
                    ? 'Expired'
                    : q.status === 'sent'
                      ? `Sent · till ${fmtShort(q.validUntil)}`
                      : 'Draft'
              }
            />
          </View>
          {(() => {
            const k = latestQuoteContract(data.contracts, q.id);
            return k?.acceptedAt ? (
              <Txt size={13} color={c.green}>
                ✔ {acceptanceProof(k)}
              </Txt>
            ) : k ? (
              <Txt size={13} muted>
                Terms link sent, not accepted yet.
              </Txt>
            ) : null;
          })()}
          {q.status !== 'accepted' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              <Btn small label="Edit" onPress={() => setQuoteOpen({ quote: q })} />
              <Btn small kind="whatsapp" label="Share PDF" onPress={() => void shareQuote(l, q)} />
              {canSendTermsLink() ? (
                <Btn small kind="whatsapp" label="Terms link" onPress={() => void sendQuoteTerms(l, q)} />
              ) : null}
              <Btn small kind="primary" label="✓ Quote accepted" onPress={() => accept(q)} />
            </View>
          ) : null}
        </View>
      ) : null}
      <HoldBox l={l} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
        {i < 2 ? <Btn small kind="whatsapp" label="Quote" onPress={() => void openWhatsApp(l.phone, quoteText(data.settings, l))} /> : null}
        {i < 2 ? (
          <Btn small label={q && q.status !== 'accepted' ? 'New quote' : 'Quote banao'} onPress={() => setQuoteOpen({ quote: null })} />
        ) : null}
        {i > 0 ? <Btn small label="←" accessibilityLabel="Back" onPress={() => void A.moveLead(l, -1)} /> : null}
        {i < 3 ? <Btn small label="→" accessibilityLabel="Next" onPress={() => void A.moveLead(l, 1)} /> : null}
        {i === 2 ? (
          <Btn
            small
            kind="primary"
            label="Create booking"
            onPress={async () => {
              const id = await A.convertLead(l);
              if (id) {
                router.navigate('/bookings');
                openBooking(id);
              }
            }}
          />
        ) : null}
        {i < 2 && l.date ? (
          <Btn
            small
            label="Booking pass"
            onPress={() =>
              setPass({ dates: [l.date], city: studioCity, events: l.events, budget: l.budget, clientName: l.name, clientPhone: l.phone })
            }
          />
        ) : null}
        <Btn small kind="ghost" label="Delete" onPress={() => confirm(`Delete lead ${l.name}?`, () => A.deleteLead(l.id))} />
      </View>
      <PassSheet prefill={pass} onClose={() => setPass(null)} onDone={() => router.push('/passes')} />
      <QuoteSheet lead={quoteOpen ? l : null} quote={quoteOpen?.quote ?? null} onClose={() => setQuoteOpen(null)} />
    </View>
  );
}

function LeadSheet({ target, onClose }: { target: Lead | 'new' | null; onClose: () => void }) {
  const editing = target && target !== 'new' ? target : null;
  const blank = () => ({
    name: '',
    phone: '',
    date: addDays(todayYMD(), 60),
    events: '',
    budget: '',
    source: 'Instagram' as string,
    packageId: null as string | null,
  });
  const [f, setF] = useState(blank);
  const [err, setErr] = useState<Errors<'name' | 'phone' | 'date' | 'budget'>>({});
  useEffect(() => {
    if (target) {
      setF(
        editing
          ? {
              name: editing.name,
              phone: editing.phone,
              date: editing.date,
              events: editing.events,
              budget: editing.budget ? String(editing.budget) : '',
              source: editing.source,
              packageId: editing.packageId,
            }
          : blank(),
      );
      setErr({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  const set = (k: Exclude<keyof ReturnType<typeof blank>, 'packageId'>) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  // Keep a custom source (e.g. "Referral (Mehra family)") selectable when editing.
  const sources = editing && !LEAD_SOURCES.includes(editing.source as never) ? [...LEAD_SOURCES, editing.source] : [...LEAD_SOURCES];

  return (
    <Sheet visible={!!target} onClose={onClose} title={editing ? 'Edit lead' : 'New lead'}>
      <Field label="Name" value={f.name} onChangeText={set('name')} error={err.name} />
      <Field label="Phone" keyboardType="phone-pad" value={f.phone} onChangeText={set('phone')} error={err.phone} />
      <DateField label="Wedding date" value={f.date} onChange={set('date')} error={err.date} />
      <HoldWarning date={f.date} leadId={editing?.id} />
      <PackagePicker
        value={f.packageId}
        onPick={(pk) =>
          setF((x) => ({ ...x, packageId: pk?.id ?? null, ...(pk ? { events: pk.events || x.events, budget: String(pk.price) } : {}) }))
        }
      />
      <Field label="Events" placeholder="Haldi, Sangeet, Wedding" value={f.events} onChangeText={set('events')} />
      <Field label="Budget (₹)" keyboardType="number-pad" value={f.budget} onChangeText={set('budget')} error={err.budget} />
      <ChipSelect label="Source" options={sources} value={f.source} onChange={set('source')} />
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label={editing ? 'Save' : 'Add'}
          kind="primary"
          onPress={async () => {
            const e = validateLead(f);
            setErr(e);
            if (Object.keys(e).length) return;
            const ok = await A.saveLead({
              id: editing?.id,
              name: f.name.trim(),
              phone: normalizeIndianMobile(f.phone) ?? f.phone.trim(),
              date: f.date,
              events: f.events.trim() || 'Wedding',
              budget: parseAmount(f.budget) ?? 0,
              source: f.source,
              stage: editing?.stage ?? 0,
              convertedBookingId: editing?.convertedBookingId ?? null,
              packageId: f.packageId,
            });
            if (ok) onClose();
          }}
        />
      </SheetActions>
    </Sheet>
  );
}
