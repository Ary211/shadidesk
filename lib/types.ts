/**
 * Domain types used by the pure logic in lib/ and by the UI.
 * Dates are always local 'YYYY-MM-DD' strings. Money is always whole rupees (integer).
 * The DB layer (db/) maps SQLite rows to and from these shapes.
 */
import type { MuhuratOverride } from './muhurat';

export type YMD = string;

export const EVENT_TYPES = ['Roka', 'Engagement', 'Haldi', 'Mehendi', 'Sangeet', 'Wedding', 'Reception', 'Pre-wedding'] as const;
export type EventType = (typeof EVENT_TYPES)[number];

/** Older data (and the web prototype) said 'Shaadi'; the app now says 'Wedding'. */
export function normalizeEventType(v: string): EventType | null {
  if (v === 'Shaadi') return 'Wedding';
  return (EVENT_TYPES as readonly string[]).includes(v) ? (v as EventType) : null;
}

/** Delivery stages, index = booking.stage (0-6). (Before phase 9b there were 6; see OLD_STAGE_TO_NEW in db/schema.) */
export const STAGES = ['Shoot done', 'Data backup', 'Photo selection', 'Editing', 'Album design', 'Album print', 'Delivered'] as const;
export const STAGE_ALBUM_PRINT = 5;
export const STAGE_DELIVERED = 6;
/** Default due date of each stage: days after the booking's last event (editable per booking). */
export const STAGE_DEFAULT_DAYS = [0, 2, 10, 25, 40, 50, 60] as const;

/** Lead pipeline stages, index = lead.stage (0-3). */
export const LEAD_STAGES = ['New', 'Quote sent', 'Confirmed', 'Lost'] as const;
export const LEAD_LOST = 3;

/** Modes you can pick when marking a payment by hand. 'Bank' = bank transfer (old name kept so old data still reads). */
export const PAYMENT_MODES = ['Cash', 'UPI', 'Card', 'Netbanking', 'Cheque', 'Bank'] as const;
/** Online (Razorpay) payments can also be Wallet / Online. */
export const ALL_PAYMENT_MODES = [...PAYMENT_MODES, 'Wallet', 'Online'] as const;
export type PaymentMode = (typeof ALL_PAYMENT_MODES)[number];
export const MODE_LABEL: Record<PaymentMode, string> = {
  Cash: 'Cash',
  UPI: 'UPI',
  Card: 'Card',
  Netbanking: 'Netbanking',
  Cheque: 'Cheque',
  Bank: 'Bank transfer',
  Wallet: 'Wallet',
  Online: 'Online',
};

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
  /** Invoice series prefix, e.g. 'BAY' -> BAY/2026-27/001 (old studios keep 'SD': issued invoice numbers never change) */
  invoicePrefix: string;
  /** Financial year of the last invoice issued, e.g. '2026-27' (series restarts each April). */
  invoiceFy: string;
  /** Next invoice number in invoiceFy. */
  invoiceNext: number;
  /** Google review link sent after delivery. */
  reviewLink: string;
  // Phase 7
  /** Contract terms with {placeholders}. '' = use the built-in default. */
  contractTemplate: string;
  /** Receipt counter: year it counts for ('' = not started) and the next number. */
  receiptYear: string;
  receiptNext: number;
  /** Payment gateway fee % (before 18% GST), for the estimate shown before sending a Razorpay link. */
  gatewayFee: number;
  // Phase 9a
  /** Studio's state, as the 2-digit GST state code ('03' = Punjab). '' = not set. */
  state: string;
  /** SAC code printed on invoices (998383 = event photography & videography). */
  sac: string;
  /** Terms printed on quotations. '' = built-in default. */
  quoteTerms: string;
  // Phase 10b
  /** Autopilot reminder days relative to the due date, e.g. '-3,0,3,7'. */
  autopilotDays: string;
  // Phase 10c
  /** Refund policy printed on the date hold token message. '' = not shown. */
  holdRefundPolicy: string;
  // Phase 10e
  /** Profit % below this shows red on a booking. */
  profitWarnPct: number;
  /** Target profit % for the "minimum price" suggestion. */
  profitTargetPct: number;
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
  // Phase 7
  /** Samaro / Kamero / Drive link. We only store the link, no photo hosting. */
  galleryLink: string;
  /** Crew member (with the Editor role) who edits and delivers this booking. */
  editorCrewId: string | null;
  // Phase 9a
  /** Client's GSTIN for a B2B tax invoice ('' = none). */
  clientGstin: string;
  /** Client's state code (place of supply). '' = same state as the studio. */
  clientState: string;
  clientAddress: string;
  /** What the package includes, one per line ("2 photographers", "40-page album"). */
  inclusions: string;
  // Phase 9b
  /** Due date per delivery stage, by stage index ('3' -> '2027-02-10'). Missing = STAGE_DEFAULT_DAYS after the last event. */
  stageDues: Record<string, YMD>;
  /** Delivery links (Google Drive / WeTransfer), one per line. */
  deliveryLinks: string;
  // Phase 10b
  /** Wasooli Autopilot payment reminders for this booking (only runs on Pro). On by default. */
  autopilot: boolean;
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
  /** Marked done by the crew (or the office) after the shoot. */
  done: boolean;
  /** Agreed rate per crew id for this event; missing = the crew member's normal rate. */
  rates?: Record<string, number>;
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
  /** BAY-2026-0001; given when the first receipt showing this payment is made. Never reused. */
  receiptNo: string;
  /** Sum of part-payments recorded against it (filled when loading; not stored on the milestone). */
  received?: number;
}

/** One part-payment against a milestone (manual, or online via Razorpay: written by the server). */
export interface Payment {
  id: string;
  bookingId: string;
  milestoneId: string;
  amount: number;
  mode: PaymentMode | '';
  paidOn: YMD;
  receiptNo: string;
  source: 'manual' | 'razorpay';
  /** Razorpay payment id for online payments. */
  ref: string;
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
  /** The event this pays for (null = general payout against their balance). */
  eventId: string | null;
  mode: PaymentMode | '';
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
  // Phase 10e: cost defaults for the profit estimate.
  /** Photographers/videographers per event. */
  crewCount: number;
  /** Album / print / lab cost for the whole booking. */
  albumCost: number;
  /** Travel, editing, other cost for the whole booking. */
  otherCost: number;
}

export const PACKAGE_EXTRAS = { crewCount: 2, albumCost: 0, otherCost: 0 } as const satisfies Pick<Package, 'crewCount' | 'albumCost' | 'otherCost'>;

/** One line on a quotation. */
export interface QuoteItem {
  name: string;
  /** Inclusions, one per line. */
  details: string;
  amount: number;
  packageId: string | null;
}

/** An event planned in a quote (becomes a real event when the quote is accepted). */
export interface QuoteEvent {
  type: EventType;
  date: YMD;
}

export const QUOTE_STATUSES = ['draft', 'sent', 'accepted'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

/** A quotation sent to a lead. "Quote accepted" turns it into a booking. */
export interface Quote {
  id: string;
  leadId: string;
  created: YMD;
  validUntil: YMD;
  items: QuoteItem[];
  /** Flat discount in rupees. */
  discount: number;
  events: QuoteEvent[];
  split: SplitKey;
  terms: string;
  status: QuoteStatus;
  /** Set when accepted and converted. */
  bookingId: string | null;
}

export const EXPENSE_CATEGORIES = ['Freelancer', 'Travel', 'Album/Lab', 'Equipment rent', 'Other'] as const;
export type ExpenseCategory = (typeof EXPENSE_CATEGORIES)[number];

export interface Expense {
  id: string;
  /** null = general studio expense (rent, software, ...). */
  bookingId: string | null;
  category: ExpenseCategory;
  amount: number;
  date: YMD;
  note: string;
}

/** Album/print order sent to a lab. Dates '' until they happen. */
export interface LabOrder {
  id: string;
  bookingId: string;
  lab: string;
  /** What was sent: "2 albums 12x36", "Canvas 24x36"... */
  item: string;
  sent: YMD;
  expected: YMD | '';
  received: YMD | '';
  note: string;
}

/**
 * A contract sent to a client. `id` doubles as the secret token in the accept link,
 * so it must be a random UUID. Terms are frozen when the contract is created.
 */
export interface Contract {
  id: string;
  /** The booking these terms are for, or null while it is a quote's terms (quoteId). */
  bookingId: string | null;
  quoteId: string | null;
  terms: string;
  /** ISO timestamp (the latest one is the current contract). */
  created: string;
  /** ISO timestamp when the client accepted ('' = not yet). */
  acceptedAt: string;
  /** Name the client typed when accepting (or the owner, if marked by hand). */
  acceptedName: string;
  /** Proof written by the server when the client tapped "I accept" ('' if marked by hand). */
  acceptedIp: string;
  acceptedDevice: string;
}

/** Studio's own shot list for an event type (one item per line). Missing = built-in default. */
export interface ShotTemplate {
  eventType: EventType;
  items: string;
}

/** A ticked shot-list item on one event. */
export interface ShotDone {
  eventId: string;
  item: string;
}

/** The whole studio's data, as loaded from SQLite. */
export interface Data {
  settings: Settings;
  bookings: Booking[];
  events: WeddingEvent[];
  milestones: Milestone[];
  /** Part-payments (and online payments) against milestones. */
  payments: Payment[];
  crew: Crew[];
  payouts: CrewPayout[];
  leads: Lead[];
  /** Muhurat dates in effect for this studio: central (or this phone's old list) + added − hidden. */
  muhurat: YMD[];
  /** The studio's own add/hide marks (long-press on the calendar). */
  muhuratOverrides: MuhuratOverride[];
  packages: Package[];
  expenses: Expense[];
  labOrders: LabOrder[];
  contracts: Contract[];
  shotTemplates: ShotTemplate[];
  shotDone: ShotDone[];
  quotes: Quote[];
}

export type IdGen = () => string;

/** Defaults for the Phase 6 booking fields (keeps older code paths short). */
export const BOOKING_EXTRAS = {
  gst: false,
  gstRate: 18,
  igst: false,
  invoiceNo: '',
  packageId: null,
  galleryLink: '',
  editorCrewId: null,
  clientGstin: '',
  clientState: '',
  clientAddress: '',
  inclusions: '',
  stageDues: {},
  deliveryLinks: '',
  autopilot: true,
} as const satisfies Pick<
  Booking,
  | 'gst'
  | 'gstRate'
  | 'igst'
  | 'invoiceNo'
  | 'packageId'
  | 'galleryLink'
  | 'editorCrewId'
  | 'clientGstin'
  | 'clientState'
  | 'clientAddress'
  | 'inclusions'
  | 'stageDues'
  | 'deliveryLinks'
  | 'autopilot'
>;

export const SETTINGS_EXTRAS = {
  gstin: '',
  address: '',
  gstRate: 18,
  invoicePrefix: 'BAY',
  invoiceFy: '',
  invoiceNext: 1,
  reviewLink: '',
  contractTemplate: '',
  receiptYear: '',
  receiptNext: 1,
  gatewayFee: 2,
  state: '',
  sac: '998383',
  quoteTerms: '',
  autopilotDays: '-3,0,3,7',
  holdRefundPolicy: '',
  profitWarnPct: 20,
  profitTargetPct: 35,
} as const satisfies Pick<
  Settings,
  | 'gstin'
  | 'address'
  | 'gstRate'
  | 'invoicePrefix'
  | 'invoiceFy'
  | 'invoiceNext'
  | 'reviewLink'
  | 'contractTemplate'
  | 'receiptYear'
  | 'receiptNext'
  | 'gatewayFee'
  | 'state'
  | 'sac'
  | 'quoteTerms'
  | 'autopilotDays'
  | 'holdRefundPolicy'
  | 'profitWarnPct'
  | 'profitTargetPct'
>;

