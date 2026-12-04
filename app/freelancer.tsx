/**
 * Freelancer home (Crew Network, spec 12.1). Requests from studios (accept / decline / counter, 24 h),
 * confirmed bookings (studio phone shown only then), availability calendar and profile.
 * A freelancer never sees a studio's clients or money: the server functions behind this screen return none.
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { confirm } from '@/components/Dialog';
import { ChipSelect, Field, MultiChips, ToggleRow } from '@/components/form';
import { InboxCard, netErr, RateSheet, SafetySheet } from '@/components/Network';
import { Banner, Btn, Card, Chip, Note, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { useToday } from '@/hooks/useToday';
import { fmtLong, fmtMonth, monthGrid, WEEKDAYS_HI } from '@/lib/dates';
import { rs } from '@/lib/money';
import {
  canCancel,
  canRate,
  checkProfile,
  currentRate,
  type Day,
  type DayStatus,
  type FreelancerProfile,
  type InboxRequest,
  NET_ROLES,
  nextDayStatus,
  type ProfileErrors,
  type ProfileForm,
  profileToForm,
  ratingText,
  sortInbox,
  STATUS_LABEL,
  timeLeft,
} from '@/lib/network';
import type { YMD } from '@/lib/types';
import { answer, freelancerCancel, myDays, myProfile, myRating, myRequests, saveProfile, setDays } from '@/services/network';
import { registerPush } from '@/services/push';
import { useAuth } from '@/store/useAuth';
import { callPhone, openWhatsApp } from '@/utils/share';

type Tab = 'requests' | 'calendar' | 'profile';
const TABS: readonly Tab[] = ['requests', 'calendar', 'profile'];
const TAB_LABEL: Record<Tab, string> = { requests: 'Requests', calendar: 'Calendar', profile: 'Profile' };

export default function Freelancer() {
  const { c } = useTheme();
  const today = useToday();
  const user = useAuth((s) => s.user);
  const hasStudio = useAuth((s) => !!s.studio);
  const signOut = useAuth((s) => s.signOut);
  const [tab, setTab] = useState<Tab>('requests');
  const [profile, setProfile] = useState<FreelancerProfile | null | undefined>(undefined);
  const [reqs, setReqs] = useState<InboxRequest[]>([]);
  const [days, setDaysState] = useState<Day[]>([]);
  const [rating, setRating] = useState<{ rating: number | null; ratings: number }>({ rating: null, ratings: 0 });
  const [state, setState] = useState<'loading' | 'ok' | 'offline'>('loading');
  const [msg, setMsg] = useState('');
  const [tick, setTick] = useState(0);

  const load = useCallback(async () => {
    if (!user) return;
    setState('loading');
    try {
      const p = await myProfile(user.id);
      setProfile(p);
      if (p) {
        const [r, d, rt] = await Promise.all([myRequests(), myDays(), myRating()]);
        setReqs(r);
        setDaysState(d);
        setRating(rt);
      } else setTab('profile');
      setState('ok');
      setTick((t) => t + 1);
    } catch {
      setState('offline');
    }
  }, [user]);

  useEffect(() => {
    void load();
    void registerPush();
  }, [load]);

  const waiting = reqs.filter((r) => r.status === 'open').length;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.bg }}>
      <ScrollView
        contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 16 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={state === 'loading'} onRefresh={() => void load()} />}
      >
        <View>
          <Title size={30}>Crew Network</Title>
          <Txt muted>
            {profile?.name || user?.fullName || user?.email} · Freelancer{profile?.verified ? ' · ✔ Verified' : ''}
          </Txt>
          {profile ? <Txt size={14} muted>Studios rate you: {ratingText(rating.rating, rating.ratings)}</Txt> : null}
        </View>
        {state === 'offline' ? <Banner tone="gold">No internet. Pull down to try again.</Banner> : null}
        {profile?.suspended ? <Banner>Your profile is suspended. Studios can't find you. Contact Bayana support.</Banner> : null}
        {msg ? <Banner tone="gold">{msg}</Banner> : null}
        <ChipSelect
          options={TABS}
          value={tab}
          onChange={setTab}
          render={(t) => (t === 'requests' && waiting ? `${TAB_LABEL[t]} (${waiting})` : TAB_LABEL[t])}
        />

        {tab === 'requests' ? (
          profile ? (
            <>
              <InboxCard refreshKey={tick} />
              <Requests list={reqs} today={today} onChanged={load} setMsg={setMsg} />
            </>
          ) : null
        ) : null}
        {tab === 'calendar' && profile ? <Calendar days={days} today={today} onChanged={load} setMsg={setMsg} /> : null}
        {tab === 'profile' && profile !== undefined ? (
          <ProfileEditor
            profile={profile}
            fallback={{ name: user?.fullName, city: user?.meta.city, phone: user?.meta.phone }}
            onSaved={() => {
              setMsg('Profile saved ✓');
              void load().then(() => setTab('requests'));
            }}
          />
        ) : null}

        {hasStudio ? <Btn label="Open my studio work" onPress={() => router.replace('/')} /> : null}
        <Btn label="Log out" kind="ghost" onPress={() => confirm('Log out?', () => void signOut(), 'Log out')} />
      </ScrollView>
    </SafeAreaView>
  );
}

function Requests({
  list,
  today,
  onChanged,
  setMsg,
}: {
  list: InboxRequest[];
  today: YMD;
  onChanged: () => Promise<void>;
  setMsg: (m: string) => void;
}) {
  const { c } = useTheme();
  const [counter, setCounter] = useState<Record<string, string>>({});
  const [openCounter, setOpenCounter] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [rateFor, setRateFor] = useState<{ id: string; name: string } | null>(null);
  const [safety, setSafety] = useState<{ id: string; name: string } | null>(null);
  const sorted = useMemo(() => sortInbox(list, today, 'open'), [list, today]);

  const act = async (id: string, f: () => Promise<unknown>, done: string) => {
    setBusy(id);
    setMsg('');
    try {
      await f();
      setMsg(done);
      await onChanged();
    } catch (e) {
      setMsg(netErr(e));
    } finally {
      setBusy(null);
    }
  };

  if (!list.length) {
    return (
      <Card>
        <Txt muted>No requests yet. Keep your calendar and profile up to date: studios in your city see you when you are free.</Txt>
      </Card>
    );
  }
  return (
    <>
      {sorted.map((r) => {
        const left = r.status === 'open' ? timeLeft(r.expiresAt) : '';
        return (
          <Card key={r.id}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
              <View style={{ flex: 1 }}>
                <Txt w="bold" size={17}>
                  {r.eventType || 'Shoot'} · {fmtLong(r.date)}
                </Txt>
                <Txt size={14} muted>
                  {r.studio}
                  {r.studioCity ? `, ${r.studioCity}` : ''} · {ratingText(r.studioRating, r.studioRatings)}
                </Txt>
              </View>
              <Chip
                label={STATUS_LABEL[r.status]}
                tone={r.status === 'accepted' ? 'green' : r.status === 'open' || r.status === 'countered' ? 'gold' : 'plain'}
              />
            </View>
            <Txt>
              {r.role}
              {r.callTime ? ` · Call ${r.callTime}` : ''}
              {r.venueArea ? ` · ${r.venueArea}` : ''}
            </Txt>
            <Txt w="bold">
              {rs(currentRate(r))}
              {r.status === 'countered' ? ` (your counter; they offered ${rs(r.offeredRate)})` : ''}
            </Txt>
            {r.note ? <Note>{r.note}</Note> : null}
            {left ? (
              <Txt size={14} color={c.red}>
                Reply in {left}
              </Txt>
            ) : null}

            {r.status === 'open' ? (
              <>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Btn
                    small
                    kind="primary"
                    label="Accept"
                    loading={busy === r.id}
                    onPress={() => void act(r.id, () => answer(r.id, 'accept'), 'Booking confirmed ✓ The day is marked busy.')}
                  />
                  <Btn small label="Counter rate" onPress={() => setOpenCounter(openCounter === r.id ? null : r.id)} />
                  <Btn
                    small
                    kind="danger"
                    label="Decline"
                    onPress={() => confirm('Decline this request?', () => act(r.id, () => answer(r.id, 'decline'), 'Declined.'), 'Decline')}
                  />
                </View>
                {openCounter === r.id ? (
                  <View style={{ gap: 8 }}>
                    <Field
                      label="Your rate (₹)"
                      keyboardType="number-pad"
                      value={counter[r.id] ?? ''}
                      onChangeText={(v) => setCounter((p) => ({ ...p, [r.id]: v.replace(/\D/g, '') }))}
                    />
                    <Btn
                      small
                      kind="primary"
                      label="Send counter"
                      disabled={!Number(counter[r.id])}
                      onPress={() =>
                        void act(r.id, () => answer(r.id, 'counter', Number(counter[r.id])), 'Counter sent. The studio has 24 h to reply.')
                      }
                    />
                    <Note>You can counter once. If the studio accepts, the booking is confirmed.</Note>
                  </View>
                ) : null}
              </>
            ) : null}

            {r.status === 'accepted' && r.studioPhone ? (
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Btn small label="Call studio" onPress={() => void callPhone(r.studioPhone)} />
                <Btn
                  small
                  kind="whatsapp"
                  label="WhatsApp"
                  onPress={() => void openWhatsApp(r.studioPhone, `Namaste, ${r.eventType} ${r.date} ki booking ke baare mein.`)}
                />
              </View>
            ) : null}
            <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
              {canRate(r, today) ? (
                <Btn small kind="primary" label="Rate studio" onPress={() => setRateFor({ id: r.id, name: r.studio })} />
              ) : null}
              {r.status !== 'open' && canCancel(r, today) ? (
                <Btn
                  small
                  kind="danger"
                  label="Cancel"
                  onPress={() =>
                    confirm(
                      r.status === 'accepted' ? 'Cancel this confirmed booking? The studio will be told.' : 'Withdraw your counter?',
                      () => act(r.id, () => freelancerCancel(r.id), 'Cancelled.'),
                      'Yes, cancel',
                    )
                  }
                />
              ) : null}
              <Btn small kind="ghost" label="Report / block" onPress={() => setSafety({ id: r.id, name: r.studio })} />
            </View>
          </Card>
        );
      })}
      <RateSheet
        target={rateFor}
        question="Did the studio pay on time and treat you well?"
        onClose={() => setRateFor(null)}
        onDone={() => void onChanged()}
      />
      <SafetySheet target={safety} onClose={() => setSafety(null)} onDone={() => void onChanged()} />
    </>
  );
}

function Calendar({
  days,
  today,
  onChanged,
  setMsg,
}: {
  days: Day[];
  today: YMD;
  onChanged: () => Promise<void>;
  setMsg: (m: string) => void;
}) {
  const { c } = useTheme();
  const [ym, setYm] = useState(() => ({ y: Number(today.slice(0, 4)), m: Number(today.slice(5, 7)) - 1 }));
  const [local, setLocal] = useState<Record<string, DayStatus>>({});
  const byDate = useMemo(() => new Map(days.map((d) => [d.date, d])), [days]);
  useEffect(() => setLocal({}), [days]);
  const grid = useMemo(() => monthGrid(ym.y, ym.m), [ym]);
  const statusOf = (d: YMD): DayStatus => local[d] ?? byDate.get(d)?.status ?? 'free';
  const move = (n: number) => setYm((p) => ({ y: p.y + Math.floor((p.m + n) / 12), m: (((p.m + n) % 12) + 12) % 12 }));

  const tap = async (d: YMD) => {
    if (d < today) return;
    if (byDate.get(d)?.booked) {
      setMsg('This day has a confirmed booking. Cancel the booking to free it.');
      return;
    }
    const next = nextDayStatus(statusOf(d));
    setLocal((p) => ({ ...p, [d]: next }));
    try {
      await setDays([d], next);
    } catch (e) {
      setMsg(netErr(e));
      setLocal((p) => {
        const { [d]: _drop, ...rest } = p;
        return rest;
      });
      return;
    }
    void onChanged();
  };

  const colour = (s: DayStatus) => (s === 'busy' ? c.red : s === 'tentative' ? c.gold : 'transparent');
  return (
    <Card>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Btn small kind="ghost" label="‹ Prev" onPress={() => move(-1)} />
        <Title size={20}>{fmtMonth(ym.y, ym.m)}</Title>
        <Btn small kind="ghost" label="Next ›" onPress={() => move(1)} />
      </View>
      <View style={{ flexDirection: 'row' }}>
        {WEEKDAYS_HI.map((w) => (
          <Txt key={w} size={12} muted style={{ flex: 1, textAlign: 'center' }}>
            {w}
          </Txt>
        ))}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {grid.map((g) => {
          const s = statusOf(g.date);
          const booked = byDate.get(g.date)?.booked;
          const past = g.date < today;
          return (
            <Pressable
              key={g.date}
              onPress={() => void tap(g.date)}
              disabled={past || !g.inMonth}
              accessibilityRole="button"
              accessibilityLabel={`${g.date} ${booked ? 'booked' : s}`}
              style={{ width: `${100 / 7}%`, aspectRatio: 1, padding: 2 }}
            >
              <View
                style={{
                  flex: 1,
                  borderRadius: 10,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: g.inMonth ? colour(s) : 'transparent',
                  borderWidth: g.date === today ? 2 : 0,
                  borderColor: c.primary,
                  opacity: past ? 0.35 : 1,
                }}
              >
                <Txt w={booked ? 'bold' : 'regular'} color={!g.inMonth ? c.line : s === 'free' ? c.ink : '#fff'}>
                  {g.day}
                </Txt>
              </View>
            </Pressable>
          );
        })}
      </View>
      <Note>Tap a day: Free → Busy (red) → Tentative (gold) → Free. Booked days (bold) change only when a booking is cancelled.</Note>
      <Txt size={14} muted>
        Studios see only whether you are free. They never see who you work for.
      </Txt>
    </Card>
  );
}

function ProfileEditor({
  profile,
  fallback,
  onSaved,
}: {
  profile: FreelancerProfile | null;
  fallback: { name?: string; city?: string; phone?: string };
  onSaved: () => void;
}) {
  const [f, setF] = useState<ProfileForm>(() => profileToForm(profile, fallback));
  const [err, setErr] = useState<ProfileErrors>({});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ProfileForm>(k: K, v: ProfileForm[K]) => setF((p) => ({ ...p, [k]: v }));
  return (
    <Card>
      <Title size={22}>{profile ? 'My profile' : 'Make your profile'}</Title>
      {!profile ? <Note>Studios in your city find you by role, date and rate. Takes 2 minutes.</Note> : null}
      <Field label="Name" value={f.name} onChangeText={(v) => set('name', v)} error={err.name} />
      <Field label="City" value={f.city} onChangeText={(v) => set('city', v)} error={err.city} placeholder="Chandigarh" />
      <MultiChips label="I work as" options={NET_ROLES} value={f.roles} onChange={(v) => set('roles', v)} />
      {err.roles ? <Banner>{err.roles}</Banner> : null}
      <Field label="Experience (years)" keyboardType="number-pad" value={f.experience} onChangeText={(v) => set('experience', v)} error={err.experience} />
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ flex: 1 }}>
          <Field label="Day rate from (₹)" keyboardType="number-pad" value={f.rateMin} onChangeText={(v) => set('rateMin', v)} error={err.rateMin} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Up to (₹)" keyboardType="number-pad" value={f.rateMax} onChangeText={(v) => set('rateMax', v)} error={err.rateMax} />
        </View>
      </View>
      <Field label="Equipment" value={f.equipment} onChangeText={(v) => set('equipment', v)} error={err.equipment} multiline placeholder="Sony A7 IV, 24-70, DJI Mini 3..." />
      <Field
        label="Portfolio links (Instagram / Drive / YouTube, one per line)"
        value={f.portfolio}
        onChangeText={(v) => set('portfolio', v)}
        error={err.portfolio}
        multiline
        autoCapitalize="none"
        placeholder="https://instagram.com/yourname"
      />
      <Field label="Languages" value={f.languages} onChangeText={(v) => set('languages', v)} placeholder="Hindi, Punjabi, English" />
      <Field label="Mobile number" keyboardType="phone-pad" value={f.phone} onChangeText={(v) => set('phone', v)} error={err.phone} maxLength={15} />
      <Note>Your number is shared with a studio only after you both confirm a booking.</Note>
      <ToggleRow label="Hide my profile (studios can't find me)" value={f.hidden} onChange={(v) => set('hidden', v)} />
      {msg ? <Banner>{msg}</Banner> : null}
      <Btn
        label="Save profile"
        kind="primary"
        loading={busy}
        onPress={async () => {
          const e = checkProfile(f);
          setErr(e);
          if (Object.keys(e).length) return;
          setBusy(true);
          setMsg('');
          try {
            await saveProfile(f);
            onSaved();
          } catch (x) {
            setMsg(netErr(x));
          } finally {
            setBusy(false);
          }
        }}
      />
    </Card>
  );
}
