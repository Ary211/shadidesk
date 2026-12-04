/** Studio > Packages: list, add/edit sheet, and a picker used by booking + lead forms. */
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { parsePositiveAmount, rs } from '@/lib/money';
import type { Package } from '@/lib/types';
import * as A from '@/store/actions';
import { useStore } from '@/store/useStore';
import { confirm } from './Dialog';
import { Row } from './domain';
import { ChipSelect, Field } from './form';
import { Sheet, SheetActions } from './Sheet';
import { Btn, Card, Note, Title, Txt } from './ui';

const NONE = '__none__';

/** Chips: "Koi nahi" + each package. Calls onPick(pkg | null). */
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
      render={(id) => (id === NONE ? 'Koi nahi' : (packages.find((p) => p.id === id)?.name ?? '?'))}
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
    if (!f.name.trim()) e.name = 'Naam daalo';
    if (price === null) e.price = 'Price 0 se zyada';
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
    <Sheet visible={!!target} onClose={onClose} title={editing ? 'Package badlo' : 'Naya package'}>
      <Field label="Naam" value={f.name} onChangeText={set('name')} error={err.name} placeholder="Gold" />
      <Field label="Events" value={f.events} onChangeText={set('events')} placeholder="Haldi, Sangeet, Shaadi" />
      <Field
        label="Kya milega (har line ek cheez)"
        multiline
        value={f.deliverables}
        onChangeText={set('deliverables')}
        placeholder={'2 albums (60 pages)\nCinematic film\nDrone'}
        style={{ minHeight: 110 }}
      />
      <Field label="Price (₹)" keyboardType="number-pad" value={f.price} onChangeText={set('price')} error={err.price} />
      <SheetActions>
        <Btn label="Cancel" onPress={onClose} />
        <Btn label="Save karo" kind="primary" disabled={busy} onPress={save} />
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
        Yahan apne packages banao. Lead ya nayi booking mein package chuno to price aur detail khud bhar jayegi, aur "Quote banao" se PDF
        jayegi.
      </Note>
      {packages.length === 0 ? <Txt muted>Abhi koi package nahi.</Txt> : null}
      <View>
        {packages.map((p, i) => (
          <Row
            key={p.id}
            last={i === packages.length - 1}
            onPress={() => setEdit(p)}
            a11y={`${p.name} package badlo`}
            right={<Txt w="bold">{rs(p.price)}</Txt>}
            actions={
              <Btn
                small
                kind="ghost"
                label="Hatao"
                onPress={() =>
                  confirm(`"${p.name}" package hatana hai? Purani bookings ka text waisa hi rahega.`, () => A.deletePackage(p.id))
                }
              />
            }
          >
            <Txt w="bold">{p.name}</Txt>
            {p.events ? <Txt muted>{p.events}</Txt> : null}
          </Row>
        ))}
      </View>
      <Btn label="+ Naya package" onPress={() => setEdit('new')} />
      <PackageSheet target={edit} onClose={() => setEdit(null)} />
    </Card>
  );
}
