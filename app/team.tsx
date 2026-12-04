/**
 * Team (owner manages; manager can only look): members, open invites (7 days, resend/cancel),
 * invite by email, change role, remove, delete studio. The server checks every action again.
 */
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { confirm, showDialog } from '@/components/Dialog';
import { ChipSelect, Field } from '@/components/form';
import { Sheet, SheetActions } from '@/components/Sheet';
import { Banner, Btn, Card, Chip, Note, Screen, Title, Txt } from '@/components/ui';
import { SkeletonList } from '@/components/Motion';
import { useTheme } from '@/hooks/useTheme';
import { isEmail, type Role, ROLE_LABEL } from '@/lib/auth';
import { INVITE_ROLES, type Invite, inviteState, needsCrew, ROLE_HELP, type TeamMember } from '@/lib/team';
import * as T from '@/services/team';
import { useAuth } from '@/store/useAuth';
import { useStore } from '@/store/useStore';
import { useSync } from '@/store/useSync';
import { openWhatsApp } from '@/utils/share';
import { create } from 'zustand';

const errText = (e: unknown) => (e instanceof T.TeamError ? e.message : 'No internet. Try again when you are online.');

export default function TeamScreen() {
  const { c } = useTheme();
  const studio = useAuth((s) => s.studio);
  const me = useAuth((s) => s.user);
  const crew = useStore((s) => s.data.crew);
  const isOwner = studio?.role === 'owner';
  const sid = studio?.id ?? '';
  const [team, setTeam] = useState<TeamMember[]>([]);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [state, setState] = useState<'loading' | 'ok' | 'offline'>('loading');
  const [msg, setMsg] = useState<{ tone: 'red' | 'green'; text: string } | null>(null);
  const [form, setForm] = useState<'invite' | TeamMember | null>(null);

  const load = useCallback(async () => {
    if (!sid) return;
    setState('loading');
    try {
      const [t, i] = await Promise.all([T.studioTeam(sid), isOwner ? T.openInvites(sid) : Promise.resolve([])]);
      setTeam(t);
      setInvites(i);
      setState('ok');
    } catch {
      setState('offline');
    }
  }, [sid, isOwner]);

  useEffect(() => void load(), [load]);

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setMsg(null);
    try {
      await fn();
      setMsg({ tone: 'green', text: ok });
      await load();
    } catch (e) {
      setMsg({ tone: 'red', text: errText(e) });
    }
  };

  const crewName = (id: string | null) => crew.find((x) => x.id === id)?.name ?? '';
  const now = new Date();

  return (
    <Screen>
      <View>
        <Title size={28}>Team</Title>
        <Txt muted>{studio?.name}</Txt>
      </View>
      {!isOwner ? <Banner tone="gold">Only the studio owner can invite or change the team.</Banner> : null}
      {state === 'offline' ? <Banner tone="gold">No internet. Team needs internet to load.</Banner> : null}
      {msg ? <Banner tone={msg.tone}>{msg.text}</Banner> : null}
      {isOwner ? <Btn label="+ Invite a member" kind="primary" onPress={() => setForm('invite')} /> : null}

      <Card>
        <Title size={20}>Members</Title>
        {state === 'loading' && !team.length ? <SkeletonList rows={2} /> : null}
        {team.map((m) => (
          <View key={m.memberId} style={{ gap: 4, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.line }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <Txt w="bold">{m.name || m.email}</Txt>
              <Chip label={ROLE_LABEL[m.role]} tone={m.role === 'owner' ? 'maroon' : 'plain'} />
              {m.userId === me?.id ? <Chip label="You" tone="gold" /> : null}
            </View>
            <Note>
              {m.email}
              {m.crewId ? ` · crew: ${crewName(m.crewId) || 'deleted'}` : ''}
            </Note>
            {isOwner && m.userId !== me?.id ? (
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <Btn small label="Change role" onPress={() => setForm(m)} />
                <Btn
                  small
                  kind="danger"
                  label="Remove"
                  onPress={() =>
                    confirm(
                      `Remove ${m.name || m.email} from the team? They lose access right away.`,
                      () => act(() => T.removeMember(m.memberId), 'Removed.'),
                      'Remove',
                    )
                  }
                />
              </View>
            ) : null}
          </View>
        ))}
      </Card>

      {isOwner ? (
        <Card>
          <Title size={20}>Invites waiting</Title>
          {invites.length === 0 ? <Txt muted>No open invites.</Txt> : null}
          {invites.map((i) => {
            const st = inviteState(i.expiresAt, now);
            return (
              <View key={i.id} style={{ gap: 4, paddingVertical: 8, borderTopWidth: 1, borderTopColor: c.line }}>
                <Txt w="bold">{i.email}</Txt>
                <Note>
                  {ROLE_LABEL[i.role]}
                  {i.crewId ? ` · ${crewName(i.crewId)}` : ''} · {st.label}
                </Note>
                <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                  <Btn small label="Resend (7 days)" onPress={() => void act(() => T.resendInvite(i.id), 'Invite renewed for 7 days.')} />
                  <Btn
                    small
                    kind="whatsapp"
                    label="Tell on WhatsApp"
                    onPress={() => void openWhatsApp(crewPhone(i.crewId), inviteMessage(studio?.name ?? '', i.email))}
                  />
                  <Btn
                    small
                    kind="danger"
                    label="Cancel"
                    onPress={() =>
                      confirm(
                        `Cancel the invite for ${i.email}?`,
                        () => act(() => T.cancelInvite(i.id), 'Invite cancelled.'),
                        'Cancel invite',
                      )
                    }
                  />
                </View>
              </View>
            );
          })}
        </Card>
      ) : null}

      <Btn label="Activity log" onPress={() => router.push('/activity')} />

      {isOwner ? (
        <Card>
          <Title size={20}>Danger zone</Title>
          <Note>Deleting the studio removes all its data from the cloud for everyone. This phone keeps its copy.</Note>
          <Btn kind="danger" label="Delete studio" onPress={() => deleteStudioFlow(studio?.name ?? '', sid)} />
        </Card>
      ) : null}

      <DeleteStudioSheet />
      <MemberSheet
        target={form}
        onClose={() => setForm(null)}
        onDone={(text) => {
          setForm(null);
          setMsg({ tone: 'green', text });
          void load();
        }}
      />
    </Screen>
  );

  function crewPhone(id: string | null) {
    return crew.find((x) => x.id === id)?.phone ?? '';
  }
}

/** WhatsApp text for the invited person (Hinglish, like every WhatsApp message). */
export function inviteMessage(studio: string, email: string) {
  return `Namaste! ${studio} ne aapko Bayana app pe team mein add kiya hai. Bayana install karke *${email}* se account banao, aap apne aap team mein aa jaoge. Invite 7 din tak valid hai. 🙏`;
}

function deleteStudioFlow(name: string, sid: string) {
  showDialog({
    title: 'Delete studio?',
    message: `This deletes "${name}" and ALL its bookings, payments and team from the cloud, for everyone. It cannot be undone. Take a backup first (Settings → Backup).`,
    buttons: [
      { label: 'Keep studio' },
      {
        label: 'Continue',
        kind: 'danger',
        onPress: () => void setTimeout(() => useDeleteConfirm.getState().open(name, sid), 50),
      },
    ],
  });
}

/* Second step: type the studio name (the server checks it too). */
const useDeleteConfirm = create<{ name: string; sid: string; visible: boolean; open: (n: string, s: string) => void; close: () => void }>(
  (set) => ({
    name: '',
    sid: '',
    visible: false,
    open: (name, sid) => set({ name, sid, visible: true }),
    close: () => set({ visible: false }),
  }),
);

export function DeleteStudioSheet() {
  const { name, sid, visible, close } = useDeleteConfirm();
  const signOut = useAuth((s) => s.signOut);
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Sheet visible={visible} onClose={close} title="Type the studio name">
      <Txt>
        To delete, type <Txt w="bold">{name}</Txt> exactly.
      </Txt>
      <Field label="Studio name" value={typed} onChangeText={setTyped} autoCapitalize="none" />
      {err ? <Banner tone="red">{err}</Banner> : null}
      <SheetActions>
        <Btn label="Cancel" onPress={close} />
        <Btn
          kind="danger"
          label="Delete forever"
          loading={busy}
          disabled={typed.trim() !== name}
          onPress={async () => {
            setBusy(true);
            try {
              await T.deleteStudio(sid, typed.trim());
              close();
              await signOut();
            } catch (e) {
              setErr(errText(e));
            } finally {
              setBusy(false);
            }
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

function MemberSheet({
  target,
  onClose,
  onDone,
}: {
  target: 'invite' | TeamMember | null;
  onClose: () => void;
  onDone: (msg: string) => void;
}) {
  const studio = useAuth((s) => s.studio);
  const crew = useStore((s) => s.data.crew);
  const editing = target && target !== 'invite' ? target : null;
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('crew');
  const [crewId, setCrewId] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setEmail('');
    setErr('');
    setRole(editing?.role ?? 'crew');
    setCrewId(editing?.crewId ?? null);
  }, [target]); // eslint-disable-line react-hooks/exhaustive-deps

  const roles: readonly Role[] = editing ? ['owner', ...INVITE_ROLES] : INVITE_ROLES;
  const submit = async () => {
    if (!editing && !isEmail(email)) return setErr('Enter a valid email');
    if (needsCrew(role) && !crewId) return setErr('Pick which crew member this person is');
    setBusy(true);
    setErr('');
    try {
      const cid = needsCrew(role) ? crewId : null;
      if (cid) await useSync.getState().syncNow(); // the server must know this crew member first
      if (editing) {
        await T.changeRole(editing.memberId, role, cid);
        onDone('Role changed.');
      } else {
        await T.inviteMember(studio!.id, email, role, cid);
        const phone = crew.find((x) => x.id === cid)?.phone ?? '';
        onDone(`Invite sent to ${email.trim().toLowerCase()} (valid 7 days).`);
        if (phone) void openWhatsApp(phone, inviteMessage(studio?.name ?? '', email.trim().toLowerCase()));
      }
    } catch (e) {
      setErr(errText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet visible={!!target} onClose={onClose} title={editing ? `Role: ${editing.name || editing.email}` : 'Invite a member'}>
      {!editing ? (
        <>
          <Field label="Their email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" />
          <Note>They create a Bayana account with this email and join automatically.</Note>
        </>
      ) : null}
      <ChipSelect label="Role" options={roles} value={role} onChange={setRole} render={(r) => ROLE_LABEL[r]} />
      <Note>{ROLE_HELP[role]}</Note>
      {needsCrew(role) ? (
        crew.length ? (
          <ChipSelect
            label="Which crew member is this?"
            options={crew.map((x) => x.id)}
            value={crewId}
            onChange={setCrewId}
            render={(id) => crew.find((x) => x.id === id)?.name ?? ''}
            scroll
          />
        ) : (
          <Banner tone="gold">Add them in the Crew tab first, then invite.</Banner>
        )
      ) : null}
      {err ? <Banner tone="red">{err}</Banner> : null}
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn label={editing ? 'Save' : 'Send invite'} kind="primary" loading={busy} onPress={() => void submit()} />
      </SheetActions>
    </Sheet>
  );
}
