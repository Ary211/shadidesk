/**
 * Keeps this phone's reminders in step with the data (owner/manager phones and phones without login).
 * Crew/editor phones schedule from their own work list instead (app/my-work.tsx).
 */
import { useEffect } from 'react';
import { isOffice } from '@/lib/auth';
import { planReminders } from '@/lib/reminders';
import { scheduleReminders } from '@/services/notifications';
import { cloudStudioId, useAuth, useRole } from '@/store/useAuth';
import { useFeature } from '@/store/usePlan';
import { useStore } from '@/store/useStore';

export function ReminderHost() {
  const data = useStore((s) => s.data);
  const office = isOffice(useRole());
  const cloud = useAuth(() => !!cloudStudioId());
  const autopilot = useFeature('autopilot') && cloud;
  useEffect(() => {
    if (!office || data.settings.isSample) return;
    // Wait for a quiet moment: sync and typing change data many times in a row.
    const t = setTimeout(() => void scheduleReminders(planReminders({ now: new Date(), office: data, autopilot })).catch(() => undefined), 3000);
    return () => clearTimeout(t);
  }, [data, office, autopilot]);
  return null;
}
