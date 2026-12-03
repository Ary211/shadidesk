import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { todayYMD } from '@/lib/dates';

/**
 * Today's local date. Re-checked whenever the app comes back to the foreground,
 * so an app left open overnight doesn't keep showing yesterday's "due today".
 */
export function useToday(): string {
  const [today, setToday] = useState(todayYMD);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') setToday(todayYMD());
    });
    return () => sub.remove();
  }, []);
  return today;
}
