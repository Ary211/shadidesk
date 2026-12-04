/**
 * In-app dialog (not the system Alert, so it matches the app's look in light and dark).
 * Use: `confirm('Delete booking?', () => deleteBooking(id))` or `showDialog({...})`.
 */
import { Modal, Pressable, View } from 'react-native';
import { create } from 'zustand';
import { useTheme } from '@/hooks/useTheme';
import { Btn, Title, Txt } from './ui';

export interface DialogButton {
  label: string;
  kind?: 'primary' | 'plain' | 'whatsapp' | 'danger';
  onPress?: () => void | Promise<unknown>;
}

interface DialogState {
  open: { title: string; message: string; buttons: DialogButton[] } | null;
  show: (d: { title: string; message: string; buttons: DialogButton[] }) => void;
  close: () => void;
}

const useDialog = create<DialogState>((set) => ({
  open: null,
  show: (d) => set({ open: d }),
  close: () => set({ open: null }),
}));

export const showDialog = (d: { title: string; message: string; buttons: DialogButton[] }) => useDialog.getState().show(d);

/** Destructive confirmation: "Are you sure?" with No / Yes. */
export function confirm(message: string, onYes: () => void | Promise<unknown>, yesLabel = 'Yes, delete') {
  showDialog({ title: 'Are you sure?', message, buttons: [{ label: 'No' }, { label: yesLabel, kind: 'danger', onPress: onYes }] });
}

export function DialogHost() {
  const { c } = useTheme();
  const open = useDialog((s) => s.open);
  const close = useDialog((s) => s.close);
  return (
    <Modal visible={!!open} transparent animationType="fade" onRequestClose={close} statusBarTranslucent>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(20,5,10,0.55)', justifyContent: 'center', padding: 20 }} onPress={close}>
        <Pressable
          onPress={() => undefined}
          style={{ backgroundColor: c.bg, borderRadius: 18, padding: 20, gap: 12, borderWidth: 1, borderColor: c.line }}
        >
          {open ? (
            <>
              <Title size={24}>{open.title}</Title>
              <Txt>{open.message}</Txt>
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 8, marginTop: 6 }}>
                {open.buttons.map((b) => (
                  <Btn
                    key={b.label}
                    label={b.label}
                    kind={b.kind ?? 'plain'}
                    onPress={() => {
                      close();
                      void b.onPress?.();
                    }}
                  />
                ))}
              </View>
            </>
          ) : null}
        </Pressable>
      </Pressable>
    </Modal>
  );
}
