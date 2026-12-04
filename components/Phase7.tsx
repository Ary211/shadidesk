/** Phase 7 UI: gallery link, lab orders, contract, shot lists, team. */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { newId } from '@/db';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import {
  acceptLink,
  contractHtml,
  contractStatus,
  contractTerms,
  DEFAULT_CONTRACT_TEMPLATE,
  isValidUrl,
  latestContract,
} from '@/lib/contract';
import { fmtLong, fmtShort, todayYMD } from '@/lib/dates';
import { labStatus, validateLabOrder } from '@/lib/lab';
import { DEFAULT_SHOTS, isCustomTemplate, shotList, shotProgress } from '@/lib/shots';
import { isEmail } from '@/lib/team';
import { type Booking, EVENT_TYPES, type EventType, type LabOrder, type WeddingEvent } from '@/lib/types';
import { firstName } from '@/lib/whatsapp';
import { addTeamMember, cloudKeys, CONTRACT_PAGE_URL, listTeam, removeTeamMember, type TeamMember } from '@/services/cloud';
import * as A from '@/store/actions';
import { useStore } from '@/store/useStore';
import { useSync } from '@/store/useSync';
import { sharePdf } from '@/utils/pdf';
import { openWhatsApp } from '@/utils/share';
import { confirm, showDialog } from './Dialog';
import { Row } from './domain';
import { ChipSelect, DateField, Field } from './form';
import { Sheet, SheetActions } from './Sheet';
import { Banner, Btn, Card, Chip, Note, Title, Txt } from './ui';

const oops = (title: string, e: unknown) =>
  showDialog({ title, message: e instanceof Error ? e.message : String(e), buttons: [{ label: 'Theek hai', kind: 'primary' }] });

/* ---------- gallery link ---------- */

export function GalleryCard({ b }: { b: Booking }) {
  const [v, setV] = useState(b.galleryLink);
  const [err, setErr] = useState('');
  useEffect(() => setV(b.galleryLink), [b.galleryLink]);
  const dirty = v.trim() !== b.galleryLink;
  const save = async () => {
    if (v.trim() && !isValidUrl(v)) return setErr('Poora link daalo (https://...)');
    setErr('');
    await A.setGallery(b.id, v);
  };
  return (
    <Card>
      <Title size={24}>Gallery link</Title>
      <Field
        label="Samaro / Kamero / Drive link"
        autoCapitalize="none"
        keyboardType="url"
        value={v}
        onChangeText={setV}
        onBlur={() => dirty && void save()}
        error={err}
        placeholder="https://..."
      />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {dirty ? <Btn label="Save" kind="primary" onPress={() => void save()} /> : null}
        {b.galleryLink && !dirty ? (
          <Btn
            label="Gallery WhatsApp pe bhejo"
            kind="whatsapp"
            onPress={() =>
              void openWhatsApp(
                b.phone,
                `Namaste ${firstName(b.client)} ji! Aapki photos ki gallery taiyaar hai 🎉\n${b.galleryLink}\nPasand aayi photos select karke bata dijiye. ${useStore.getState().data.settings.studio}`,
              )
            }
          />
        ) : null}
      </View>
    </Card>
  );
}

/* ---------- lab orders ---------- */

const LAB_TONE = { received: 'green', late: 'red', soon: 'gold', waiting: 'plain' } as const;

export function LabCard({ b }: { b: Booking }) {
  const today = useToday();
  const orders = useStore((s) => s.data.labOrders).filter((o) => o.bookingId === b.id);
  const [edit, setEdit] = useState<LabOrder | 'new' | null>(null);
  return (
    <Card>
      <Title size={24}>Album lab</Title>
      {orders.length === 0 ? <Txt muted>Album ya print lab ko bheja? Yahan likho, late hua to Aaj screen pe yaad dilayenge.</Txt> : null}
      {orders.map((o, i) => {
        const st = labStatus(o, today);
        const label =
          st === 'received'
            ? `Aa gaya ${fmtShort(o.received)}`
            : st === 'late'
              ? 'Late!'
              : o.expected
                ? `Expected ${fmtShort(o.expected)}`
                : 'Bheja';
        return (
          <Row
            key={o.id}
            last={i === orders.length - 1}
            onPress={() => setEdit(o)}
            a11y={`${o.item} edit`}
            right={<Chip tone={LAB_TONE[st]} label={label} />}
            actions={
              st !== 'received' ? (
                <Btn small kind="primary" label="Aa gaya ✓" onPress={() => void A.saveLabOrder({ ...o, received: todayYMD() })} />
              ) : undefined
            }
          >
            <Txt w="bold">{o.item}</Txt>
            <Txt size={14} muted>
              {o.lab} · bheja {fmtShort(o.sent)}
              {o.note ? ' · ' + o.note : ''}
            </Txt>
          </Row>
        );
      })}
      <Btn label="+ Lab order" onPress={() => setEdit('new')} />
      <LabSheet target={edit} bookingId={b.id} onClose={() => setEdit(null)} />
    </Card>
  );
}

function LabSheet({ target, bookingId, onClose }: { target: LabOrder | 'new' | null; bookingId: string; onClose: () => void }) {
  const editing = target && target !== 'new' ? target : null;
  const lastLab = useStore((s) => s.data.labOrders.at(-1)?.lab ?? '');
  const blank = () => ({ lab: lastLab, item: '', sent: todayYMD(), expected: '', received: '', note: '' });
  const [f, setF] = useState(blank);
  const [err, setErr] = useState<ReturnType<typeof validateLabOrder>>({});
  useEffect(() => {
    if (!target) return;
    setF(
      editing
        ? {
            lab: editing.lab,
            item: editing.item,
            sent: editing.sent,
            expected: editing.expected,
            received: editing.received,
            note: editing.note,
          }
        : blank(),
    );
    setErr({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target]);
  const set = (k: keyof ReturnType<typeof blank>) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  return (
    <Sheet visible={!!target} onClose={onClose} title={editing ? 'Lab order' : 'Naya lab order'}>
      <Field label="Lab" value={f.lab} onChangeText={set('lab')} error={err.lab} placeholder="Classic Album Lab" />
      <Field label="Kya bheja" value={f.item} onChangeText={set('item')} error={err.item} placeholder="2 albums 12x36" />
      <DateField label="Bheja" value={f.sent} onChange={set('sent')} error={err.sent} />
      <DateField label="Kab tak aayega" value={f.expected} onChange={set('expected')} error={err.expected} />
      {f.expected ? <Btn small kind="ghost" label="Expected date hatao" onPress={() => set('expected')('')} /> : null}
      {editing ? (
        <>
          <DateField label="Aa gaya (date)" value={f.received} onChange={set('received')} error={err.received} />
          {f.received ? <Btn small kind="ghost" label="Abhi nahi aaya" onPress={() => set('received')('')} /> : null}
        </>
      ) : null}
      <Field label="Note" value={f.note} onChangeText={set('note')} />
      <SheetActions>
        {editing ? (
          <Btn
            label="Hatao"
            kind="danger"
            onPress={() => confirm(`"${editing.item}" order hatana hai?`, async () => (await A.deleteLabOrder(editing.id)) && onClose())}
          />
        ) : null}
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label="Save"
          kind="primary"
          onPress={async () => {
            const e = validateLabOrder(f);
            setErr(e);
            if (Object.keys(e).length) return;
            if (
              await A.saveLabOrder({
                id: editing?.id,
                bookingId,
                lab: f.lab.trim(),
                item: f.item.trim(),
                sent: f.sent,
                expected: f.expected,
                received: f.received,
                note: f.note.trim(),
              })
            )
              onClose();
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

/* ---------- contract ---------- */

export function ContractCard({ b }: { b: Booking }) {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  const loggedIn = useSync((s) => !!s.userId);
  const k = latestContract(data.contracts, b.id);
  const st = contractStatus(k);
  const [manual, setManual] = useState(false);
  const [name, setName] = useState('');

  const create = async () => {
    const terms = contractTerms(data, b);
    const contract = { id: newId(), bookingId: b.id, terms, created: new Date().toISOString(), acceptedAt: '', acceptedName: '' };
    if (await A.saveContract(contract)) return contract;
    return null;
  };
  const sendLink = async () => {
    const kk = k && st === 'sent' ? k : await create();
    if (!kk) return;
    const { url, key } = cloudKeys();
    const link = acceptLink(CONTRACT_PAGE_URL, url, key, kk.id);
    void useSync.getState().syncNow(); // the page reads it from the cloud: upload now
    void openWhatsApp(
      b.phone,
      `Namaste ${firstName(b.client)} ji, ${data.settings.studio} ka agreement. Padh ke apna naam likh ke accept kar dijiye:\n${link}`,
    );
  };
  const pdf = async () => {
    const kk = k ?? (await create());
    if (!kk) return;
    await sharePdf(contractHtml(data.settings, b, kk), `Agreement-${b.client}`, 'Agreement bhejo').catch((e) => oops('PDF nahi bana', e));
  };
  const canLink = loggedIn && !!CONTRACT_PAGE_URL;

  return (
    <Card>
      <Title size={24}>Agreement</Title>
      {st === 'accepted' && k ? (
        <Banner tone="green">
          ✔ {k.acceptedName} ne accept kiya · {fmtLong(k.acceptedAt.slice(0, 10))}
        </Banner>
      ) : st === 'sent' && k ? (
        <Banner tone="gold">Bheja {fmtShort(k.created.slice(0, 10))}, abhi accept nahi hua.</Banner>
      ) : (
        <Txt muted>Terms Studio settings se aayengi (booking ki details khud bhar jayengi).</Txt>
      )}
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        {st !== 'accepted' && canLink ? <Btn label="Accept link WhatsApp pe" kind="whatsapp" onPress={() => void sendLink()} /> : null}
        <Btn label="PDF" onPress={() => void pdf()} />
        {st !== 'accepted' ? <Btn label="Haath se accept mark karo" kind="ghost" onPress={() => setManual(true)} /> : null}
        {k ? (
          <Btn
            small
            kind="ghost"
            label="Naya banao"
            onPress={() =>
              confirm(
                'Purana agreement hata ke nayi terms ke saath naya banayein?',
                async () => (await A.deleteContract(k.id)) && void (await create()),
              )
            }
          />
        ) : null}
      </View>
      {!canLink ? (
        <Note>Client se online accept karwane ke liye Cloud login aur accept page chahiye (README dekho). Tab tak PDF bhejo.</Note>
      ) : null}
      <Sheet visible={manual} onClose={() => setManual(false)} title="Accept mark karo">
        <Txt>Client ne kagaz pe sign kiya ya WhatsApp pe "haan" bola? Unka naam likho.</Txt>
        <Field label="Client ka naam" value={name} onChangeText={setName} />
        {name.trim().length > 0 && name.trim().length < 2 ? <Txt color={c.red}>Poora naam</Txt> : null}
        <SheetActions>
          <Btn label="Cancel" onPress={() => setManual(false)} />
          <Btn
            label="Accepted ✓"
            kind="primary"
            disabled={name.trim().length < 2}
            onPress={async () => {
              const kk = k ?? (await create());
              if (kk && (await A.saveContract({ ...kk, acceptedAt: new Date().toISOString(), acceptedName: name.trim() + ' (manual)' })))
                setManual(false);
            }}
          />
        </SheetActions>
      </Sheet>
    </Card>
  );
}

/* ---------- shot lists ---------- */

export function ShotButton({ e }: { e: WeddingEvent }) {
  const data = useStore((s) => s.data);
  const [open, setOpen] = useState(false);
  const p = shotProgress(data, e);
  return (
    <>
      <Btn
        small
        kind={p.done === p.total ? 'plain' : 'ghost'}
        label={`📋 ${p.done}/${p.total}`}
        accessibilityLabel={`${e.type} shot list`}
        onPress={() => setOpen(true)}
      />
      <ShotSheet e={open ? e : null} onClose={() => setOpen(false)} />
    </>
  );
}

function ShotSheet({ e, onClose }: { e: WeddingEvent | null; onClose: () => void }) {
  const { c } = useTheme();
  const data = useStore((s) => s.data);
  if (!e)
    return (
      <Sheet visible={false} onClose={onClose} title="">
        {null}
      </Sheet>
    );
  const list = shotList(data, e.type);
  const { doneSet } = shotProgress(data, e);
  return (
    <Sheet visible onClose={onClose} title={`${e.type} shot list`}>
      <Note>{fmtShort(e.date)} · tick karte jao. List Studio settings mein badal sakte ho.</Note>
      {list.map((item) => {
        const on = doneSet.has(item);
        return (
          <Pressable
            key={item}
            onPress={() => void A.setShotDone(e.id, item, !on)}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on }}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48 }}
          >
            <View
              style={{
                width: 26,
                height: 26,
                borderRadius: 6,
                borderWidth: 2,
                borderColor: on ? c.green : c.line,
                backgroundColor: on ? c.green : 'transparent',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              {on ? (
                <Txt w="bold" color="#fff">
                  ✓
                </Txt>
              ) : null}
            </View>
            <Txt style={{ flex: 1, textDecorationLine: on ? 'line-through' : 'none' }} muted={on}>
              {item}
            </Txt>
          </Pressable>
        );
      })}
      <SheetActions>
        <Btn label="Band karo" kind="primary" onPress={onClose} />
      </SheetActions>
    </Sheet>
  );
}

export function ShotTemplatesCard() {
  const data = useStore((s) => s.data);
  const [type, setType] = useState<EventType>('Shaadi');
  const [text, setText] = useState('');
  const current = useMemo(() => shotList(data, type).join('\n'), [data, type]);
  useEffect(() => setText(current), [current]);
  const custom = isCustomTemplate(data, type);
  return (
    <Card>
      <Title size={22}>Shot lists</Title>
      <Note>Har event type ki list. Booking mein har event pe 📋 se tick karo. Team photographer ko bhi yahi dikhegi.</Note>
      <ChipSelect options={EVENT_TYPES} value={type} onChange={setType} scroll />
      <Field
        label={custom ? 'Aapki list (ek line = ek shot)' : 'Default list (ek line = ek shot)'}
        multiline
        value={text}
        onChangeText={setText}
        style={{ minHeight: 180 }}
      />
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Btn label="List save karo" kind="primary" disabled={text.trim() === current} onPress={() => void A.setShotTemplate(type, text)} />
        {custom ? (
          <Btn
            label="Default wapas lao"
            kind="ghost"
            onPress={() => confirm(`${type} ki default list wapas laayein?`, () => A.setShotTemplate(type, ''))}
          />
        ) : null}
      </View>
      <Note>
        Default {type}: {DEFAULT_SHOTS[type].length} shots
      </Note>
    </Card>
  );
}

/* ---------- contract template (Studio) ---------- */

export function ContractTemplateCard() {
  const settings = useStore((s) => s.data.settings);
  const [t, setT] = useState(settings.contractTemplate || DEFAULT_CONTRACT_TEMPLATE);
  useEffect(() => setT(settings.contractTemplate || DEFAULT_CONTRACT_TEMPLATE), [settings.contractTemplate]);
  const saved = settings.contractTemplate || DEFAULT_CONTRACT_TEMPLATE;
  return (
    <Card>
      <Title size={22}>Agreement terms</Title>
      <Field label="Terms" multiline value={t} onChangeText={setT} style={{ minHeight: 260 }} />
      <Note>Placeholders: {'{studio} {client} {events} {package} {total} {schedule}'}</Note>
      <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
        <Btn
          label="Terms save karo"
          kind="primary"
          disabled={t === saved}
          onPress={() => void A.saveSettings({ ...settings, contractTemplate: t.trim() === DEFAULT_CONTRACT_TEMPLATE ? '' : t })}
        />
        {settings.contractTemplate ? (
          <Btn
            label="Default terms"
            kind="ghost"
            onPress={() => confirm('Default terms wapas laayein?', () => A.saveSettings({ ...settings, contractTemplate: '' }))}
          />
        ) : null}
      </View>
      <Note>Bheje hue agreements nahi badlenge; nayi terms agle agreement se lagengi.</Note>
    </Card>
  );
}

/* ---------- team (Studio, owner only) ---------- */

export function TeamCard() {
  const { c } = useTheme();
  const userId = useSync((s) => s.userId);
  const crew = useStore((s) => s.data.crew);
  const [list, setList] = useState<TeamMember[] | null>(null);
  const [err, setErr] = useState('');
  const [email, setEmail] = useState('');
  const [crewId, setCrewId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = () =>
    listTeam()
      .then((l) => {
        setList(l);
        setErr('');
      })
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)));
  useEffect(() => {
    if (userId) void load();
  }, [userId]);

  if (!userId) return null;
  const name = (id: string) => crew.find((x) => x.id === id)?.name ?? '(crew hata diya)';
  return (
    <Card>
      <Title size={22}>Team login</Title>
      <Note>
        Photographer ka email daalo aur use crew member se jodo. Woh app mein usi email se login karega aur use sirf apne assigned events
        dikhenge (client, venue, time, shot list) — paisa bilkul nahi.
      </Note>
      {list?.map((m, i) => (
        <Row
          key={m.email}
          last={i === list.length - 1}
          actions={
            <Btn
              small
              kind="ghost"
              label="Hatao"
              onPress={() =>
                confirm(`${m.email} ka access hatana hai?`, async () => {
                  await removeTeamMember(m.email).catch((e) => oops('Nahi hua', e));
                  await load();
                })
              }
            />
          }
        >
          <Txt w="bold">{name(m.crewId)}</Txt>
          <Txt size={14} muted>
            {m.email} · photographer
          </Txt>
        </Row>
      ))}
      {list && list.length === 0 ? <Txt muted>Abhi koi team login nahi.</Txt> : null}
      {crew.length === 0 ? (
        <Txt muted>Pehle Crew tab mein crew member add karo.</Txt>
      ) : (
        <>
          <Field label="Photographer ka email" autoCapitalize="none" keyboardType="email-address" value={email} onChangeText={setEmail} />
          <ChipSelect label="Kaun hai (crew)" options={crew.map((x) => x.id)} value={crewId} render={name} onChange={setCrewId} scroll />
          <Btn
            label="Access do"
            kind="primary"
            disabled={busy || !isEmail(email) || !crewId}
            onPress={async () => {
              setBusy(true);
              try {
                await addTeamMember(userId, email, crewId!);
                setEmail('');
                setCrewId(null);
                await load();
                void useSync.getState().syncNow(); // their events must be in the cloud for them to see
              } catch (e) {
                oops('Access nahi diya', e);
              } finally {
                setBusy(false);
              }
            }}
          />
        </>
      )}
      {err ? <Txt color={c.red}>{err}</Txt> : null}
      <Note>Unhe batao: app install karo → Studio → Cloud sync → yahi email → code. Bas.</Note>
    </Card>
  );
}
