/**
 * Keeps this phone's reminders in step with the data (owner/manager phones and phones without login).
 * Crew/editor phones schedule from their own work list instead (app/my-work.tsx).
 */
import { useEffect } from 'react';
import { isOffice } from '@/lib/auth';
import { planReminders } from '@/lib/reminders';
import { listenForTaps, scheduleReminders } from '@/services/notifications';
import { useRole } from '@/store/useAuth';
import { useStore } from '@/store/useStore';

export function ReminderHost() {
  const data = useStore((s) => s.data);
  const office = isOffice(useRole());
  useEffect(() => listenForTaps(), []);
  useEffect(() => {
    if (!office || data.settings.isSample) return;
    // Wait for a quiet moment: sync and typing change data many times in a row.
    const t = setTimeout(() => void scheduleReminders(planReminders({ now: new Date(), office: data })).catch(() => undefined), 3000);
    return () => clearTimeout(t);
  }, [data, office]);
  return null;
}
