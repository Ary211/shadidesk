/**
 * Plans (spec 12.0). Free vs Pro, and which features Pro unlocks. The app uses hasFeature() only to show or hide
 * buttons; the server (private.has_feature in Postgres) refuses Pro actions from Free studios on its own.
 * Billing is not built yet: the Bayana admin sets a studio's plan from the admin screen.
 * TODO(billing): subscription payments (Razorpay subscriptions) -> admin_set_plan from a webhook.
 */
export type PlanKey = 'free' | 'pro';
export type Feature = 'autopilot' | 'date_hold' | 'crew_network' | 'booking_pass';

export const PRO_FEATURES: readonly Feature[] = ['autopilot', 'date_hold', 'crew_network', 'booking_pass'];

/** What the upgrade screen says about each Pro feature. Plain facts, no made-up numbers. */
export const FEATURE_INFO: Record<Feature, { title: string; text: string }> = {
  autopilot: {
    title: 'Wasooli Autopilot',
    text: 'Payment reminders go out on their own: before the due date, on the day and after. Stops when the client pays.',
  },
  date_hold: {
    title: 'Date Hold Token',
    text: 'Client pays a small token to hold a date. Paid: the lead becomes a booking. Not paid in time: the date is free again.',
  },
  crew_network: {
    title: 'Crew Network bookings',
    text: 'Send booking requests to freelancers in your city who are free on your date. Searching is free for everyone.',
  },
  booking_pass: {
    title: 'Booking Pass (post)',
    text: "Pass a client you can't take to another studio and earn a referral fee. Taking passes stays free.",
  },
};

/** Always free (listed on the upgrade screen so nobody thinks they will lose these). */
export const FREE_LIST = [
  'Bookings, calendar, crew and leads',
  'WhatsApp reminders (one tap)',
  'Receipts, invoices and quotations',
  'Client status link',
  'Profit per booking',
  'Searching the Crew Network',
] as const;

export interface StudioPlan {
  plan: PlanKey;
  /** Last day Pro is valid (YYYY-MM-DD), or '' for no end date / Free. */
  validUntil: string;
  features: Feature[];
  /** This studio already asked for Pro. */
  requested: boolean;
}

export const FREE_PLAN: StudioPlan = { plan: 'free', validUntil: '', features: [], requested: false };

export function hasFeature(p: StudioPlan | null | undefined, f: Feature): boolean {
  return !!p && p.plan === 'pro' && p.features.includes(f);
}

/** Server row (studio_features) -> StudioPlan. Anything odd -> Free. */
export function parsePlan(data: unknown): StudioPlan {
  const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | undefined;
  if (!r || typeof r !== 'object') return FREE_PLAN;
  const plan: PlanKey = r.plan === 'pro' ? 'pro' : 'free';
  const features = Array.isArray(r.features) ? (r.features.filter((x) => PRO_FEATURES.includes(x as Feature)) as Feature[]) : [];
  return {
    plan,
    validUntil: plan === 'pro' && typeof r.valid_until === 'string' ? r.valid_until.slice(0, 10) : '',
    features: plan === 'pro' ? features : [],
    requested: r.requested === true,
  };
}
