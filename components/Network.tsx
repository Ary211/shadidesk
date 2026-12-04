/** Crew Network + plan bits shared by the freelancer screen, "Crew dhoondo" and More: Pro badge, rating, report. */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useTheme } from '@/hooks/useTheme';
import { NetError, block, rate, report, type Inbox, markRead, notifications } from '@/services/network';
import { PlanError } from '@/services/plans';
import { confirm } from './Dialog';
import { Field } from './form';
import { Sheet, SheetActions } from './Sheet';
import { Banner, Btn, Card, Note, Title, Txt } from './ui';

export const netErr = (e: unknown) => (e instanceof NetError || e instanceof PlanError ? e.message : 'Something went wrong. Try again.');

export function ProBadge() {
  const { c } = useTheme();
  return (
    <View style={{ backgroundColor: c.gold, borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2, alignSelf: 'flex-start' }}>
      <Txt w="bold" size={13} color={c.onGold}>
        PRO
      </Txt>
    </View>
  );
}

/** Shown instead of a Pro action on a Free studio. */
export function ProNeeded({ what }: { what: string }) {
  return (
    <Banner tone="gold">
      {what} is a Pro feature.{' '}
      <Txt w="bold" onPress={() => router.push('/upgrade')} style={{ textDecorationLine: 'underline' }}>
        See Pro
      </Txt>
    </Banner>
  );
}

export function Stars({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const { c } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: 6 }}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Pressable
          key={n}
          onPress={() => onChange(n)}
          accessibilityRole="radio"
          accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}
          accessibilityState={{ selected: value === n }}
          style={{ minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center' }}
        >
          <Txt size={30} color={n <= value ? c.gold : c.line}>
            ★
          </Txt>
        </Pressable>
      ))}
    </View>
  );
}

/** Rate the other side of a confirmed booking (after the event). */
export function RateSheet({
  target,
  question,
  onClose,
  onDone,
}: {
  target: { id: string; name: string } | null;
  question: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [stars, setStars] = useState(0);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (target) {
      setStars(0);
      setNote('');
      setMsg('');
    }
  }, [target]);
  return (
    <Sheet visible={!!target} onClose={onClose} title={`Rate ${target?.name ?? ''}`}>
      <Txt>{question}</Txt>
      <Stars value={stars} onChange={setStars} />
      <Field label="Short note (optional)" value={note} onChangeText={setNote} maxLength={200} />
      <Note>Only the average and the number of ratings are shown to others.</Note>
      {msg ? <Banner>{msg}</Banner> : null}
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn
          label="Save rating"
          kind="primary"
          disabled={!stars}
          loading={busy}
          onPress={async () => {
            if (!target) return;
            setBusy(true);
            try {
              await rate(target.id, stars, note);
              onDone();
              onClose();
            } catch (e) {
              setMsg(netErr(e));
            } finally {
              setBusy(false);
            }
          }}
        />
      </SheetActions>
    </Sheet>
  );
}

/** Block or report the other side of a request. */
export function SafetySheet({
  target,
  onClose,
  onDone,
}: {
  target: { id: string; name: string } | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [why, setWhy] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    if (target) {
      setWhy('');
      setMsg('');
    }
  }, [target]);
  return (
    <Sheet visible={!!target} onClose={onClose} title={target?.name ?? ''}>
      <Txt w="semibold">Report a problem</Txt>
      <Field label="What happened?" value={why} onChangeText={setWhy} multiline maxLength={500} />
      <Btn
        label="Send report to Bayana"
        disabled={why.trim().length < 3}
        onPress={async () => {
          if (!target) return;
          try {
            await report(target.id, why);
            setMsg('Report sent. Bayana will look at it.');
            setWhy('');
          } catch (e) {
            setMsg(netErr(e));
          }
        }}
      />
      <Txt w="semibold" style={{ marginTop: 8 }}>
        Block
      </Txt>
      <Note>You won't get requests from each other again. Open requests between you are cancelled.</Note>
      <Btn
        label={`Block ${target?.name ?? ''}`}
        kind="danger"
        onPress={() =>
          confirm(
            `Block ${target?.name ?? ''}?`,
            async () => {
              if (!target) return;
              try {
                await block(target.id);
                onDone();
                onClose();
              } catch (e) {
                setMsg(netErr(e));
              }
            },
            'Yes, block',
          )
        }
      />
      {msg ? <Banner tone="gold">{msg}</Banner> : null}
      <SheetActions>
        <Btn label="Close" onPress={onClose} />
      </SheetActions>
    </Sheet>
  );
}

/** Unread updates (request answered, booking confirmed...). Marks them read once shown. */
export function InboxCard({ refreshKey }: { refreshKey: number }) {
  const [items, setItems] = useState<Inbox[]>([]);
  useEffect(() => {
    let live = true;
    notifications()
      .then((list) => {
        if (!live) return;
        const unread = list.filter((x) => !x.read).slice(0, 5);
        setItems(unread);
        if (unread.length) void markRead().catch(() => undefined);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [refreshKey]);
  if (!items.length) return null;
  return (
    <Card>
      <Title size={20}>New updates</Title>
      {items.map((n) => (
        <View key={n.id}>
          <Txt w="semibold">{n.title}</Txt>
          <Txt size={14} muted>
            {n.body}
          </Txt>
        </View>
      ))}
    </Card>
  );
}
