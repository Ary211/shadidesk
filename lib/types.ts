/**
 * Domain types used by the pure logic in lib/ and by the UI.
 * Dates are always local 'YYYY-MM-DD' strings. Money is always whole rupees (integer).
 * The DB layer (db/) maps SQLite rows to and from these shapes.
 */

export type YMD = string;

export const EVENT_TYPES = ['Roka', 'Engagement', 'Haldi', 'Mehendi', 'Sangeet', 'Shaadi', 'Reception', 'Pre-wedding'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Delivery stages, index = booking.stage (0-5). */
export const STAGES = ['Shoot ho gaya', 'Editing', 'Client selection', 'Album design', 'Album print', 'Delivered'] as const;
export const STAGE_ALBUM_PRINT = 4;
export const STAGE_DELIVERED = 5;

/** Lead pipeline stages, index = lead.stage (0-3). */
export const LEAD_STAGES = ['Naya', 'Quote bheja', 'Pakka', 'Haath se gaya'] as const;
export const LEAD_LOST = 3;

export const PAYMENT_MODES = ['UPI', 'Cash', 'Bank', 'Cheque'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const LEAD_SOURCES = ['Instagram', 'Referral', 'WedMeGood', 'Google', 'Walk-in'] as const;

export const SPLITS = {
  '30-40-30': [30, 40, 30],
  '50-50': [50, 50],
  '25-50-25': [25, 50, 25],
  '100': [100],
} as const;
export type SplitKey = keyof typeof SPLITS;
// Explicit order: Object.keys would put '100' first (JS sorts integer-like keys first).
export const SPLIT_KEYS: SplitKey[] = ['30-40-30', '50-50', '25-50-25', '100'];

export interface Settings {
  studio: string;
  owner: string;
  phone: string;
  upi: string;
  split: SplitKey;
  /** Extra % on muhurat dates. */
  markup: number;
  reminderTemplate: string;
  quoteTemplate: string;
  /** True while the app holds the built-in sample data. */
  isSample: boolean;
  // Phase 6
  gstin: string;
  address: string;
  /** Default GST % for new invoices. */
  gstRate: number;
  /** Invoice series prefix, e.g. 'SD' -> SD/2026-27/001 */
  invoicePrefix: string;
  /** Financial year of the last invoice issued, e.g. '2026-27' (series restarts each April). */
  invoiceFy: string;
  /** Next invoice number in invoiceFy. */
  invoiceNext: number;
  /** Google review link sent after delivery. */
  reviewLink: string;
}

export interface Booking {
  id: string;
  client: string;
  phone: string;
  city: string;
  package: string;
  total: number;
  created: YMD;
  notes: string;
  stage: number;
  lock: boolean;
  // Phase 6
  /** "GST lagao": invoice shows GST. Booking total is GST-inclusive. */
  gst: boolean;
  gstRate: number;
  /** Client from another state: IGST instead of CGST+SGST. */
  igst: boolean;
  /** Set once the first invoice is generated; never changes after. */
  invoiceNo: string;
  packageId: string | null;
}

export interface WeddingEvent {
  id: string;
  bookingId: string;
  type: EventType;
  date: YMD;
  /** 'HH:mm' or '' */
  time: string;
  venue: string;
  /** Crew ids assigned (from event_crew). */
  crew: string[];
}

export interface Milestone {
  id: string;
  bookingId: string;
  label: string;
  amount: number;
  due: YMD;
  paid: boolean;
  paidOn: YMD | '';
  mode: PaymentMode | '';
}

export interface Crew {
  id: string;
  name: string;
  role: string;
  rate: number;
  phone: string;
}

/** One payout to a crew member. paid_total = sum of these. bookingId links it to a booking (Phase 6 expenses). */
export interface CrewPayout {
  id: string;
  crewId: string;
  bookingId: string | null;
  amount: number;
  date: YMD;
}

export interface Lead {
  id: string;
  name: string;
  phone: string;
  date: YMD;
  events: string;
  budget: number;
  source: string;
  stage: number;
  /** Set when "Booking banao" converts it. Kept (not deleted) so conversion % can be reported. */
  convertedBookingId: string | null;
  packageId: string | null;
}

/** A studio package offered to clients (Studio > Packages). */
export interface Package {
  id: string;
  name: string;
  /** Included events, free text: "Haldi, Sangeet, Shaadi" */
  events: string;
  /** Deliverables, one per line: "2 albums\n4K film" */
  deliverables: string;
  price: number;
}

export const EXPENSE_CATEGORIES = ['Freelancer', 'Travel', 'Album/Lab', 'Equipment rent', 'Other'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface Expense {
  id: string;
  bookingId: string;
  category: ExpenseCategory;
  amount: number;
  date: YMD;
  note: string;
}

/** The whole studio's data, as loaded from SQLite. */
export interface Data {
  settings: Settings;
  bookings: Booking[];
  events: WeddingEvent[];
  milestones: Milestone[];
  crew: Crew[];
  payouts: CrewPayout[];
  leads: Lead[];
  muhurat: YMD[];
  packages: Package[];
  expenses: Expense[];
}

export type IdGen = () => string;

/** Defaults for the Phase 6 booking fields (keeps older code paths short). */
export const BOOKING_EXTRAS = { gst: false, gstRate: 18, igst: false, invoiceNo: '', packageId: null } as const satisfies Pick<
  Booking,
  'gst' | 'gstRate' | 'igst' | 'invoiceNo' | 'packageId'
>;

export const SETTINGS_EXTRAS = {
  gstin: '',
  address: '',
  gstRate: 18,
  invoicePrefix: 'SD',
  invoiceFy: '',
  invoiceNext: 1,
  reviewLink: '',
} as const satisfies Pick<Settings, 'gstin' | 'address' | 'gstRate' | 'invoicePrefix' | 'invoiceFy' | 'invoiceNext' | 'reviewLink'>;
