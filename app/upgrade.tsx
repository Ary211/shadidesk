/**
 * Bayana Pro (spec 12.0): what Pro gives, what stays free, and "Ask for Pro". No prices or reviews are invented here:
 * payments are not built yet, so the Bayana team turns Pro on by hand after you ask.
 * TODO(billing): replace "Ask for Pro" with a subscription checkout.
 */
import { useState } from 'react';
import { View } from 'react-native';
import { netErr, ProBadge } from '@/components/Network';
import { Banner, Btn, Card, Note, Screen, Title, Txt } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import { fmtLong } from '@/lib/dates';
import { FEATURE_INFO, FREE_LIST, PRO_FEATURES } from '@/lib/plans';
import type { YMD } from '@/lib/types';
import { requestPro } from '@/services/plans';
import { useAuth, useRole } from '@/store/useAuth';
import { usePlan } from '@/store/usePlan';

export default function Upgrade() {
  const { c } = useTheme();
  const plan = usePlan((s) => s.plan);
  const sid = useAuth((s) => (s.status === 'signedIn' ? (s.studio?.id ?? null) : null));
  const owner = useRole() === 'owner';
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const pro = plan.plan === 'pro';

  return (
    <Screen>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Title size={26}>{pro ? 'You are on Pro' : 'Your plan: Free'}</Title>
          {pro ? <ProBadge /> : null}
        </View>
        {pro ? <Txt muted>{plan.validUntil ? `Valid till ${fmtLong(plan.validUntil as YMD)}` : 'No end date'}</Txt> : null}
      </Card>

      <Card>
        <Title size={22}>Pro gives you</Title>
        {PRO_FEATURES.map((f) => (
          <View key={f} style={{ gap: 2, paddingVertical: 4 }}>
            <Txt w="bold">
              {pro ? '✓ ' : ''}
              {FEATURE_INFO[f].title}
            </Txt>
            <Txt size={14} muted>
              {FEATURE_INFO[f].text}
            </Txt>
          </View>
        ))}
      </Card>

      <Card>
        <Title size={22}>Always free</Title>
        {FREE_LIST.map((x) => (
          <Txt key={x}>✓ {x}</Txt>
        ))}
        <Txt size={14} muted>
          Freelancers in the Crew Network are always free.
        </Txt>
      </Card>

      {!pro ? (
        sid ? (
          <Card>
            {plan.requested ? (
              <Banner tone="green">You asked for Pro. The Bayana team will contact you on your studio number.</Banner>
            ) : (
              <>
                <Note>Online payment for Pro is coming soon. For now, ask and the Bayana team turns Pro on for your studio.</Note>
                {msg ? <Banner>{msg}</Banner> : null}
                <Btn
                  label="Ask for Pro"
                  kind="primary"
                  disabled={!owner}
                  loading={busy}
                  onPress={async () => {
                    setBusy(true);
                    setMsg('');
                    try {
                      await requestPro(sid);
                      await usePlan.getState().load(sid);
                    } catch (e) {
                      setMsg(netErr(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
                {!owner ? (
                  <Txt size={14} color={c.mut}>
                    Only the studio owner can ask.
                  </Txt>
                ) : null}
              </>
            )}
          </Card>
        ) : (
          <Banner tone="gold">Pro works with a cloud login. Make an account first (More → Settings → Account).</Banner>
        )
      ) : null}
    </Screen>
  );
}
