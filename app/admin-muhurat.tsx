/**
 * Bayana admins only: central muhurat dates per region. Paste "2027-01-22,north[,source]" lines,
 * check the preview, save. The server (RLS: public.is_app_admin()) refuses everyone else; this screen
 * only hides itself.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';
import { confirm } from '@/components/Dialog';
import { ChipSelect, Field } from '@/components/form';
import { Banner, Btn, Card, Note, Screen, Title, Txt } from '@/components/ui';
import { SkeletonList } from '@/components/Motion';
import { useTheme } from '@/hooks/useTheme';
import { fmtShort, todayYMD } from '@/lib/dates';
import { parseAdminLines, REGION_LABEL, REGIONS, type Region } from '@/lib/muhurat';
import { type CentralRow, deleteCentral, listCentral, MuhuratError, saveCentral } from '@/services/muhurat';
import { useMuhurat } from '@/store/useMuhurat';

export default function AdminMuhurat() {
  const { c } = useTheme();
  const isAdmin = useMuhurat((s) => s.isAdmin);
  const thisYear = Number(todayYMD().slice(0, 4));
  const [region, setRegion] = useState<Region>('north');
  const [year, setYear] = useState(thisYear + 1);
  const [rows, setRows] = useState<CentralRow[]>([]);
  const [text, setText] = useState('');
  const [state, setState] = useState<'loading' | 'ok' | 'error'>('loading');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const preview = useMemo(() => parseAdminLines(text), [text]);

  const load = useCallback(async () => {
    setState('loading');
    try {
      setRows(await listCentral(region, year));
      setState('ok');
    } catch {
      setState('error');
    }
  }, [region, year]);

  useEffect(() => {
    if (isAdmin) void load();
  }, [isAdmin, load]);

  if (!isAdmin) {
    return (
      <Screen>
        <Banner tone="gold">Only Bayana admins can open this screen.</Banner>
      </Screen>
    );
  }

  const save = async () => {
    if (!preview.rows.length || preview.errors.length) return;
    setBusy(true);
    setMsg('');
    try {
      await saveCentral(preview.rows);
      setMsg(`Saved ${preview.rows.length} date${preview.rows.length > 1 ? 's' : ''} ✓ Phones get them on their next sync (within 12 h).`);
      setText('');
      await load();
    } catch (e) {
      setMsg(e instanceof MuhuratError ? e.message : 'Could not save.');
    } finally {
      setBusy(false);
    }
  };

  const remove = (r: CentralRow) =>
    confirm(`Delete ${fmtShort(r.date)} (${REGION_LABEL[r.region]}) for every studio in this region?`, async () => {
      try {
        await deleteCentral([r.id]);
        await load();
      } catch (e) {
        setMsg(e instanceof MuhuratError ? e.message : 'Could not delete.');
      }
    });

  return (
    <Screen>
      <Title size={28}>Central muhurat dates</Title>
      <Note>Every studio in the region gets these. Studios can still add or hide a date for themselves (long-press in Calendar).</Note>

      <Card>
        <Title size={22}>Add dates</Title>
        <Field
          label="One per line: date, region, source (optional)"
          multiline
          autoCapitalize="none"
          value={text}
          onChangeText={(v) => {
            setText(v);
            setMsg('');
          }}
          placeholder={'2027-01-22,north,Drik Panchang\n2027-01-23,north'}
          style={{ minHeight: 140, fontFamily: undefined }}
        />
        {text.trim() ? (
          <>
            <Txt w="semibold">
              Preview: {preview.rows.length} ok
              {preview.errors.length ? `, ${preview.errors.length} to fix` : ''}
            </Txt>
            {preview.errors.slice(0, 8).map((e) => (
              <Txt key={e.line} size={14} color={c.red}>
                Line {e.line}: {e.reason} — “{e.text.slice(0, 40)}”
              </Txt>
            ))}
            {preview.rows.slice(0, 12).map((r) => (
              <Txt key={r.date + r.region} size={14}>
                {fmtShort(r.date)} · {REGION_LABEL[r.region]}
                {r.source ? ` · ${r.source}` : ''}
              </Txt>
            ))}
            {preview.rows.length > 12 ? <Note>…and {preview.rows.length - 12} more</Note> : null}
          </>
        ) : null}
        <Btn
          kind="primary"
          label={preview.errors.length ? 'Fix the lines in red first' : preview.rows.length ? `Save ${preview.rows.length} dates` : 'Save dates'}
          disabled={!preview.rows.length || preview.errors.length > 0}
          loading={busy}
          onPress={() => void save()}
        />
        {msg ? <Txt size={14}>{msg}</Txt> : null}
      </Card>

      <Card>
        <Title size={22}>Saved dates</Title>
        <ChipSelect<Region> options={REGIONS} render={(r) => REGION_LABEL[r]} value={region} onChange={setRegion} />
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center' }}>
          <Btn small label="←" accessibilityLabel="Previous year" onPress={() => setYear((y) => y - 1)} />
          <Txt w="bold">{year}</Txt>
          <Btn small label="→" accessibilityLabel="Next year" onPress={() => setYear((y) => y + 1)} />
        </View>
        {state === 'error' ? <Banner tone="gold">Could not load. Check the internet.</Banner> : null}
        {state === 'loading' && !rows.length ? <SkeletonList rows={2} /> : null}
        {state === 'ok' && !rows.length ? <Txt muted>No dates for {REGION_LABEL[region]} in {year} yet.</Txt> : null}
        {rows.map((r, i) => (
          <View
            key={r.id}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderTopWidth: i ? 1 : 0, borderTopColor: c.line }}
          >
            <Txt style={{ flex: 1 }}>
              {fmtShort(r.date)}
              {r.source ? <Txt muted size={14}> · {r.source}</Txt> : null}
            </Txt>
            <Btn small label="Delete" onPress={() => remove(r)} />
          </View>
        ))}
      </Card>
    </Screen>
  );
}
