/** Building blocks for the account screens: branded frame, password field with show/hide, submit guard. */
import Ionicons from '@expo/vector-icons/Ionicons';
import { type ReactNode, useCallback, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View, type TextInputProps } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { TOUCH } from '@/constants/theme';
import { useTheme } from '@/hooks/useTheme';
import { friendlyAuthError } from '@/lib/auth';
import { AuthError } from '@/services/auth';
import { BRAND } from '@/src/config/brand';
import { Field } from './form';
import { Title, Txt } from './ui';

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const { c } = useTheme();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: c.rail }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={{ flexGrow: 1 }} keyboardShouldPersistTaps="handled">
          <View style={{ alignItems: 'center', paddingTop: 32, paddingBottom: 24, gap: 6 }}>
            <View
              style={{
                width: 64,
                height: 64,
                borderRadius: 32,
                borderWidth: 3,
                borderColor: c.gold,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Title size={34} color={c.gold} style={{ lineHeight: 44 }}>
                {BRAND.monogram}
              </Title>
            </View>
            <Title size={28} color={c.onRail}>
              {BRAND.name}
            </Title>
            <Txt size={14} color={c.onRail} style={{ opacity: 0.85 }}>
              {BRAND.tagline}
            </Txt>
          </View>
          <View style={{ flex: 1, backgroundColor: c.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 24, gap: 16 }}>
            <View style={{ gap: 4 }}>
              <Title size={26}>{title}</Title>
              {subtitle ? <Txt muted>{subtitle}</Txt> : null}
            </View>
            {children}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function PasswordField({ label, error, ...rest }: TextInputProps & { label: string; error?: string }) {
  const { c } = useTheme();
  const [show, setShow] = useState(false);
  return (
    <View>
      <Field
        label={label}
        error={error}
        secureTextEntry={!show}
        autoCapitalize="none"
        autoCorrect={false}
        style={{ paddingRight: 52 }}
        {...rest}
      />
      <Pressable
        onPress={() => setShow((s) => !s)}
        accessibilityRole="button"
        accessibilityLabel={show ? 'Hide password' : 'Show password'}
        style={{ position: 'absolute', right: 0, bottom: 0, width: TOUCH, height: TOUCH, alignItems: 'center', justifyContent: 'center' }}
      >
        <Ionicons name={show ? 'eye-off-outline' : 'eye-outline'} size={22} color={c.mut} />
      </Pressable>
    </View>
  );
}

/**
 * Runs an async action once at a time: `busy` drives the button's loading state and a ref blocks a
 * second tap before React re-renders (no double sign-ups). Errors become friendly text in `error`.
 */
export function useSubmit() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = useCallback(async (fn: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      setError(e instanceof AuthError ? e.message : friendlyAuthError(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);
  return { busy, error, setError, run };
}

export function ErrorText({ text }: { text: string }) {
  const { c } = useTheme();
  if (!text) return null;
  return (
    <Txt w="semibold" color={c.red} accessibilityLiveRegion="polite">
      {text}
    </Txt>
  );
}

export function LinkBtn({ label, onPress }: { label: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="link"
      style={{ minHeight: TOUCH, justifyContent: 'center', alignSelf: 'center', paddingHorizontal: 8 }}
    >
      <Txt w="semibold" color={c.primary}>
        {label}
      </Txt>
    </Pressable>
  );
}
