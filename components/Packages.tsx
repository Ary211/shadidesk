/** Studio > Packages: list, add/edit sheet, and a picker used by booking + lead forms. */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { parsePositiveAmount, rs } from '@/lib/money';
import type { Package } from '@/lib/types';
import * as A from '@/store/actions';
import { useStore } from '@/store/useStore';
import { confirm } from './Dialog';
import { Row } from './domain';
import { eventTypesFromText } from '@/lib/quotes';
import { EVENT_TYPES } from '@/lib/types';
import { ChipSelect, Field, MultiChips } from './form';
import { Sheet, SheetActions } from './Sheet';
import { Btn, Card, Note, Title, Txt } from './ui';

const NONE = '__none__';

/** Chips: "None" + each package. Calls onPick(pkg | null). */
export function PackagePicker({
  value,
  onPick,
  label = 'Package',
}: {
  value: string | null;
  onPick: (p: Package | null) => void;
  label?: string;
}) {
  const packages = useStore((s) => s.data.packages);
  if (!packages.length) return null;
  const opts = [NONE, ...packages.map((p) => p.id)];
  return (
    <ChipSelect
      label={label}
      scroll
      options={opts}
      value={value ?? NONE}
      render={(id) => (id === NONE ? 'None' : (packages.find((p) => p.id === id)?.name ?? '?'))}
      onChange={(id) => onPick(id === NONE ? null : (packages.find((p) => p.id === id) ?? null))}
    />
  );
}

export { packageText } from '@/lib/builders';

function PackageSheet({ target, onClose }: { target: Package | 'new' | null; onClose: () => void }) {
  const editing = target && target !== 'new' ? target : null;
  const [f, setF] = useState({ name: '', events: '', deliverables: '', price: '' });
  const [err, setErr] = useState<{ name?: string; price?: string }>({});
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!target) return;
    setF(
      editing
        ? { name: editing.name, events: editing.events, deliverables: editing.deliverables, price: String(editing.price) }
        : { name: '', events: '', deliverables: '', price: '' },
    );
    setErr({});
  }, [target, editing]);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const save = async () => {
    const price = parsePositiveAmount(f.price);
    const e: typeof err = {};
    if (!f.name.trim()) e.name = 'Enter a name';
    if (price === null) e.price = 'Price must be more than 0';
    setErr(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const ok = await A.savePackage({
      id: editing?.id,
      name: f.name.trim(),
      events: f.events.trim(),
      deliverables: f.deliverables.trim(),
      price: price ?? 0,
    });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Sheet visible={!!target} onClose={onClose} title={editing ? 'Edit package' : 'New package'}>
      <Field label="Name" value={f.name} onChangeText={set('name')} error={err.name} placeholder="Gold" />
      <MultiChips
        label="Default events (added to a new booking)"
        options={EVENT_TYPES}
        value={eventTypesFromText(f.events)}
        onChange={(v) => set('events')(v.join(', '))}
      />
      <Field
        label="Inclusions (one per line)"
        multiline
        value={f.deliverables}
        onChangeText={set('deliverables')}
        placeholder={'2 photographers\n1 cinematographer\nDrone\n40-page album\nHighlight film'}
        style={{ minHeight: 110 }}
      />
      <Field label="Price (₹)" keyboardType="number-pad" value={f.price} onChangeText={set('price')} error={err.price} />
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn label="Save" kind="primary" disabled={busy} onPress={save} />
      </SheetActions>
    </Sheet>
  );
}

export function PackagesCard() {
  const packages = useStore((s) => s.data.packages);
  const [edit, setEdit] = useState<Package | 'new' | null>(null);
  return (
    <Card>
      <Title size={22}>Packages</Title>
      <Note>
        Create your packages here. Pick one in a lead or new booking and the price and details fill in automatically; "Create quote" sends a
        PDF.
      </Note>
      {packages.length === 0 ? <Txt muted>No packages yet.</Txt> : null}
      <View>
        {packages.map((p, i) => (
          <Row
            key={p.id}
            last={i === packages.length - 1}
            onPress={() => setEdit(p)}
            a11y={`${p.name} package edit`}
            right={<Txt w="bold">{rs(p.price)}</Txt>}
            actions={
              <Btn
                small
                kind="ghost"
                label="Delete"
                onPress={() => confirm(`Delete package "${p.name}"? Existing bookings keep their text.`, () => A.deletePackage(p.id))}
              />
            }
          >
            <Txt w="bold">{p.name}</Txt>
            {p.events ? <Txt muted>{p.events}</Txt> : null}
            {p.deliverables ? (
              <Txt size={13} muted numberOfLines={2}>
                {p.deliverables.split('\n').filter(Boolean).join(' · ')}
              </Txt>
            ) : null}
          </Row>
        ))}
      </View>
      <Btn label="+ New package" onPress={() => setEdit('new')} />
      <PackageSheet target={edit} onClose={() => setEdit(null)} />
    </Card>
  );
}
