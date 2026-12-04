/**
 * Wasooli Autopilot (spec 12.2), app side: the reminder schedule setting and the "Bhejna hai" task list.
 * The server picks what is due (quiet hours, stop on paid, one message per client per day); see
 * supabase/migrations/..._autopilot.sql and supabase/functions/autopilot-run.
 */
export const DEFAULT_AUTOPILOT_DAYS = '-3,0,3,7';
export const MAX_STEPS = 6;
const MIN_DAY = -30;
const MAX_DAY = 60;

/** "-3, 0, +3, 7" -> [-3, 0, 3, 7]. Sorted, unique, within -30..60, at most 6. Junk -> the default. */
export function parseAutopilotDays(text: unknown): number[] {
  const parts = String(text ?? '')
    .split(/[\s,]+/)
    .filter(Boolean);
  const nums = parts.map((p) => (/^[+-]?\d{1,2}$/.test(p) ? Number(p) : NaN));
  if (!nums.length || nums.some((x) => !Number.isFinite(x) || x < MIN_DAY || x > MAX_DAY)) return parseAutopilotDays(DEFAULT_AUTOPILOT_DAYS);
  return [...new Set(nums)].sort((a, b) => a - b).slice(0, MAX_STEPS);
}

/** Error text for the Settings field, or '' if fine. */
export function checkAutopilotDays(text: string): string {
  const parts = text.split(/[\s,]+/).filter(Boolean);
  if (!parts.length) return 'Enter at least one day, e.g. -3, 0, 3, 7';
  if (parts.length > MAX_STEPS) return `At most ${MAX_STEPS} reminders`;
  if (parts.some((p) => !/^[+-]?\d{1,2}$/.test(p) || Number(p) < MIN_DAY || Number(p) > MAX_DAY))
    return 'Whole days from -30 to 60 (minus = before the due date)';
  return '';
}

export const formatAutopilotDays = (days: readonly number[]) => days.map((d) => (d > 0 ? `+${d}` : String(d))).join(', ');

/** "3 days before, on the due date, 3 and 7 days after". */
export function describeDays(days: readonly number[]): string {
  const before = days.filter((d) => d < 0).map((d) => -d);
  const after = days.filter((d) => d > 0);
  const out: string[] = [];
  if (before.length) out.push(`${before.join(' and ')} day${before.length === 1 && before[0] === 1 ? '' : 's'} before`);
  if (days.includes(0)) out.push('on the due date');
  if (after.length) out.push(`${after.join(' and ')} day${after.length === 1 && after[0] === 1 ? '' : 's'} after`);
  return out.join(', ');
}

/** One "Bhejna hai" task from the server (Mode A: the owner taps to send on WhatsApp). */
export interface AutopilotTask {
  id: string;
  bookingId: string;
  milestoneId: string;
  client: string;
  phone: string;
  label: string;
  amount: number;
  due: string;
  step: number;
  message: string;
  createdAt: string;
}

export const parseTasks = (data: unknown): AutopilotTask[] =>
  (Array.isArray(data) ? (data as Record<string, unknown>[]) : []).map((r) => ({
    id: String(r.id ?? ''),
    bookingId: String(r.booking_id ?? ''),
    milestoneId: String(r.milestone_id ?? ''),
    client: String(r.client ?? ''),
    phone: String(r.phone ?? ''),
    label: String(r.label ?? ''),
    amount: Number(r.amount ?? 0) || 0,
    due: String(r.due ?? ''),
    step: Number(r.step ?? 0) || 0,
    message: String(r.message ?? ''),
    createdAt: String(r.created_at ?? ''),
  }));

/** "3 days before due" / "due today" / "7 days late". */
export const stepLabel = (step: number) => (step < 0 ? `${-step} day${step === -1 ? '' : 's'} before due` : step === 0 ? 'due today' : `${step} day${step === 1 ? '' : 's'} late`);

/** WhatsApp Cloud API connection status (no secrets ever come back). */
export interface WaStatus {
  connected: boolean;
  phone: string;
  template: string;
  lang: string;
  webhookToken: string;
  connectedAt: string;
}

export function parseWaStatus(data: unknown): WaStatus | null {
  const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (!r || typeof r !== 'object') return null;
  return {
    connected: r.connected === true,
    phone: String(r.display_phone ?? ''),
    template: String(r.template_name ?? ''),
    lang: String(r.template_lang ?? ''),
    webhookToken: String(r.verify_token ?? ''),
    connectedAt: String(r.connected_at ?? ''),
  };
}
