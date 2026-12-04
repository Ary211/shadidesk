/**
 * Bayana admins only (app_admins): studio plans (Free / Pro, with Pro requests on top), Crew Network freelancers
 * (verify = blue tick, suspend) and reports. Every call is refused by the server for anyone else; this screen only hides.
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { confirm } from '@/components/Dialog';
import { ChipSelect, Field } from '@/components/form';
import { SkeletonList } from '@/components/Motion';
import { netErr, ProBadge } from '@/components/Network';
import { Banner, Btn, Card, Chip, Note, Screen, Txt } from '@/components/ui';
import { addDays, fmtShort, isValidYMD, todayYMD } from '@/lib/dates';
import { ratingText } from '@/lib/network';
import type { YMD } from '@/lib/types';
import {
  adminCloseReport,
  adminFreelancers,
  adminReports,
  adminSetFreelancer,
  adminSetPlan,
  adminStudios,
  type AdminFreelancer,
  type AdminReport,
  type AdminStudio,
} from '@/services/plans';
import { useMuhurat } from '@/store/useMuhurat';

type Tab = 'studios' | 'freelancers' | 'reports';
const TABS: readonly Tab[] = ['studios', 'freelancers', 'reports'];
const LABEL: Record<Tab, string> = { studios: 'Studio plans', freelancers: 'Freelancers', reports: 'Reports' };

export default function Admin() {
  const isAdmin = useMuhurat((s) => s.isAdmin);
  const [tab, setTab] = useState<Tab>('studios');
  const [q, setQ] = useState('');
  const [studios, setStudios] = useState<AdminStudio[]>([]);
  const [free, setFree] = useState<AdminFreelancer[]>([]);
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [msg, setMsg] = useState('');
  const [until, setUntil] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setState('loading');
    try {
      if (tab === 'studios') setStudios(await adminStudios(q));
      else if (tab === 'freelancers') setFree(await adminFreelancers(q));
      else setReports(await adminReports());
      setState('ok');
    } catch {
      setState('error');
    }
  }, [tab, q]);

  useEffect(() => {
    if (!isAdmin) return;
    const t = setTimeout(() => void load(), 300);
    return () => clearTimeout(t);
  }, [isAdmin, load]);

  if (!isAdmin) {
    return (
      <Screen>
        <Banner tone="gold">Only Bayana admins can open this screen.</Banner>
      </Screen>
    );
  }

  const run = async (f: () => Promise<unknown>, done: string) => {
    setMsg('');
    try {
      await f();
      setMsg(done);
      await load();
    } catch (e) {
      setMsg(netErr(e));
    }
  };

  return (
    <Screen>
      <ChipSelect options={TABS} value={tab} onChange={setTab} render={(t) => LABEL[t]} />
      <Btn small label="Muhurat dates →" onPress={() => router.push('/admin-muhurat')} />
      {tab !== 'reports' ? <Field label="Search name or city" value={q} onChangeText={setQ} /> : null}
      {msg ? <Banner tone="gold">{msg}</Banner> : null}
      {state === 'loading' ? <SkeletonList rows={4} /> : null}
      {state === 'error' ? <Banner>Could not load. Check internet.</Banner> : null}

      {state === 'ok' && tab === 'studios'
        ? studios.map((s) => {
            const u = until[s.id] ?? addDays(todayYMD(), 30);
            return (
              <Card key={s.id}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <Txt w="bold">{s.name}</Txt>
                    <Txt size={14} muted>
                      {s.city || '—'} · {s.members} login{s.members === 1 ? '' : 's'}
                    </Txt>
                  </View>
                  {s.plan === 'pro' ? <ProBadge /> : <Chip label="Free" />}
                </View>
                {s.requested ? <Chip label="Asked for Pro" tone="gold" /> : null}
                {s.plan === 'pro' ? <Txt size={14}>{s.validUntil ? `Pro till ${fmtShort(s.validUntil as YMD)}` : 'Pro, no end date'}</Txt> : null}
                <Field label="Pro valid till (YYYY-MM-DD, empty = no end)" value={u} onChangeText={(v) => setUntil((p) => ({ ...p, [s.id]: v }))} />
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Btn
                    small
                    kind="primary"
                    label={s.plan === 'pro' ? 'Update Pro' : 'Give Pro'}
                    disabled={!!u && !isValidYMD(u)}
                    onPress={() => void run(() => adminSetPlan(s.id, 'pro', u, 'admin'), `${s.name} is on Pro.`)}
                  />
                  {s.plan === 'pro' ? (
                    <Btn
                      small
                      kind="danger"
                      label="Back to Free"
                      onPress={() => confirm(`Move ${s.name} to Free?`, () => run(() => adminSetPlan(s.id, 'free', '', 'admin'), 'Moved to Free.'), 'Yes')}
                    />
                  ) : null}
                </View>
              </Card>
            );
          })
        : null}

      {state === 'ok' && tab === 'freelancers'
        ? free.map((f) => (
            <Card key={f.id}>
              <Txt w="bold">
                {f.name}
                {f.verified ? ' ✔' : ''}
              </Txt>
              <Txt size={14} muted>
                {f.city} · {f.roles.join(', ')} · {ratingText(f.rating, f.ratings)} · {f.phone}
              </Txt>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                {f.suspended ? <Chip label="Suspended" tone="red" /> : null}
                {f.hidden ? <Chip label="Hidden by them" /> : null}
                {f.reports ? <Chip label={`${f.reports} report${f.reports > 1 ? 's' : ''}`} tone="red" /> : null}
              </View>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                <Btn
                  small
                  kind={f.verified ? 'plain' : 'primary'}
                  label={f.verified ? 'Remove tick' : 'Verify ✔'}
                  onPress={() => void run(() => adminSetFreelancer(f.id, !f.verified, null), 'Saved.')}
                />
                <Btn
                  small
                  kind="danger"
                  label={f.suspended ? 'Unsuspend' : 'Suspend'}
                  onPress={() =>
                    f.suspended
                      ? void run(() => adminSetFreelancer(f.id, null, false), 'Unsuspended.')
                      : confirm(`Suspend ${f.name}? Studios stop seeing them and open requests are cancelled.`, () =>
                          run(() => adminSetFreelancer(f.id, null, true), 'Suspended.'), 'Suspend')
                  }
                />
              </View>
            </Card>
          ))
        : null}

      {state === 'ok' && tab === 'reports' ? (
        reports.length === 0 ? (
          <Note>No open reports.</Note>
        ) : (
          reports.map((r) => (
            <Card key={r.id}>
              <Txt w="bold">{r.freelancer ? `About freelancer: ${r.freelancer}` : `About studio: ${r.studio}`}</Txt>
              <Txt>{r.reason}</Txt>
              <Txt size={14} muted>
                {r.createdAt.slice(0, 10)}
              </Txt>
              <Btn small label="Mark handled" onPress={() => void run(() => adminCloseReport(r.id), 'Closed.')} />
            </Card>
          ))
        )
      ) : null}
    </Screen>
  );
}
