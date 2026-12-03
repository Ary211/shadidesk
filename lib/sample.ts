/**
 * Built-in sample data (from the prototype), with dates relative to `today`
 * so it always looks alive: some payments overdue, a crew clash, a locked album, etc.
 */
import { addDays } from './dates';
import type { Booking, Crew, CrewPayout, Data, EventType, IdGen, Lead, Milestone, PaymentMode, Settings, WeddingEvent, YMD } from './types';

/** Muhurat dates from the prototype (North India list — users should check with their pandit/panchang). */
export const DEFAULT_MUHURAT: YMD[] = [
  '2026-12-02',
  '2026-12-03',
  '2026-12-04',
  '2026-12-05',
  '2026-12-06',
  '2026-12-11',
  '2026-12-12',
  '2027-01-15',
  '2027-01-18',
  '2027-01-19',
  '2027-01-20',
  '2027-01-24',
  '2027-01-26',
  '2027-01-27',
  '2027-01-30',
  '2027-01-31',
  '2027-02-02',
  '2027-02-10',
  '2027-02-12',
  '2027-02-15',
  '2027-02-16',
  '2027-02-20',
  '2027-02-21',
  '2027-02-27',
  '2027-02-28',
  '2027-03-01',
  '2027-03-02',
  '2027-03-10',
  '2027-03-11',
  '2027-03-12',
  '2027-03-14',
  '2027-12-02',
  '2027-12-07',
  '2027-12-08',
  '2027-12-09',
  '2027-12-12',
  '2027-12-13',
  '2027-12-14',
];

export const DEFAULT_REMINDER_TEMPLATE =
  'Namaste {client} ji, {studio} ki taraf se ek chhota sa reminder: {label} ki payment {amount} ki due date {due} hai. UPI ID: {upi}. Payment karke screenshot bhej dijiye. Dhanyavaad!';

export const DEFAULT_QUOTE_TEMPLATE =
  'Namaste {name} ji, {studio} se baat kar rahe hain. {events} ({date}) ke liye hamare packages {budget} ke aas-paas se shuru hote hain. Portfolio aur detail quote bhej dein?';

/** Settings for a brand-new empty studio. */
export function defaultSettings(): Settings {
  return {
    studio: 'Mera Studio',
    owner: '',
    phone: '',
    upi: '',
    split: '30-40-30',
    markup: 20,
    reminderTemplate: DEFAULT_REMINDER_TEMPLATE,
    quoteTemplate: DEFAULT_QUOTE_TEMPLATE,
    isSample: false,
  };
}

export function emptyData(settings: Settings = defaultSettings(), muhurat: YMD[] = DEFAULT_MUHURAT.slice()): Data {
  return { settings, bookings: [], events: [], milestones: [], crew: [], payouts: [], leads: [], muhurat };
}

export function buildSampleData(today: YMD, newId: IdGen): Data {
  const d = (n: number) => addDays(today, n);

  const crewDef: [string, string, number, string, number][] = [
    ['Rohit Sharma', 'Candid photographer', 6000, '9876500011', 6000],
    ['Simran Kaur', 'Cinematographer', 8000, '9876500012', 8000],
    ['Aman Verma', 'Drone operator', 5000, '9876500013', 0],
    ['Faiz Khan', 'Traditional photographer', 4000, '9876500014', 4000],
    ['Neha Joshi', 'Video editor', 3000, '9876500015', 0],
  ];
  const crew: Crew[] = crewDef.map(([name, role, rate, phone]) => ({ id: newId(), name, role, rate, phone }));
  // c1..c5 in the prototype
  const C = (n: number): string => crew[n - 1]!.id;

  const bookings: Booking[] = [];
  const events: WeddingEvent[] = [];
  const milestones: Milestone[] = [];

  type Ev = [EventType, number, string, string, number[]];
  type Ms = [string, number, number, number?, PaymentMode?];
  const add = (b: Omit<Booking, 'id' | 'created'> & { createdDay: number }, evs: Ev[], mss: Ms[]): string => {
    const id = newId();
    const { createdDay, ...rest } = b;
    bookings.push({ id, created: d(createdDay), ...rest });
    for (const [type, day, time, venue, cr] of evs) {
      events.push({ id: newId(), bookingId: id, type, date: d(day), time, venue, crew: cr.map(C) });
    }
    for (const [label, amount, dueDay, paidDay, mode] of mss) {
      const paid = paidDay !== undefined;
      milestones.push({
        id: newId(),
        bookingId: id,
        label,
        amount,
        due: d(dueDay),
        paid,
        paidOn: paid ? d(paidDay) : '',
        mode: paid ? (mode ?? 'UPI') : '',
      });
    }
    return id;
  };

  add(
    {
      client: 'Ananya Mehra & Kabir Kapoor',
      phone: '9810011223',
      city: 'Chandigarh',
      package: 'Gold: 4 din, 2 album, film',
      total: 320000,
      createdDay: -60,
      notes: 'Sangeet pe drone chahiye. Dulhan ki side se contact: Mrs. Mehra.',
      stage: 0,
      lock: true,
    },
    [
      ['Haldi', 6, '10:00', 'Mehra residence, Sector 8', [4]],
      ['Sangeet', 7, '19:00', 'Hotel Mountview', [1, 2, 3]],
      ['Shaadi', 8, '18:00', 'Forest Hill Resort', [1, 2, 4]],
      ['Reception', 9, '20:00', 'Taj Chandigarh', [2, 4]],
    ],
    [
      ['Advance (30%)', 96000, -60, -58, 'UPI'],
      ['Shaadi se pehle (40%)', 128000, 1],
      ['Delivery pe (30%)', 96000, 40],
    ],
  );
  const b2 = add(
    {
      client: 'Harpreet & Jaskaran Gill',
      phone: '9814022334',
      city: 'Mohali',
      package: 'Silver: 2 din, 1 album',
      total: 185000,
      createdDay: -90,
      notes: 'Album mein family photos zyada chahiye.',
      stage: 2,
      lock: true,
    },
    [
      ['Roka', -20, '12:00', 'Gill farmhouse', [4]],
      ['Shaadi', -12, '11:00', 'Gurdwara Sahib, Phase 3B2', [1, 2, 4]],
    ],
    [
      ['Advance (30%)', 55500, -90, -89, 'UPI'],
      ['Shaadi se pehle (40%)', 74000, -19, -18, 'Cash'],
      ['Delivery pe (30%)', 55500, -5],
    ],
  );
  add(
    {
      client: 'Sneha Reddy & Arjun Rao',
      phone: '9849033445',
      city: 'Hyderabad',
      package: 'Destination: 2 din, film, album',
      total: 260000,
      createdDay: -30,
      notes: 'Travel aur stay client ki taraf se.',
      stage: 0,
      lock: true,
    },
    [
      ['Mehendi', 20, '16:00', 'Taj Falaknuma', [1]],
      ['Shaadi', 21, '07:00', 'Taj Falaknuma', [1, 2, 3]],
    ],
    [
      ['Advance (30%)', 78000, -30, -29, 'Bank'],
      ['Shaadi se pehle (40%)', 104000, 5],
      ['Delivery pe (30%)', 78000, 51],
    ],
  );
  add(
    {
      client: 'Riya Arora & Dev Malhotra',
      phone: '9876044556',
      city: 'Kasauli',
      package: 'Pre-wedding shoot',
      total: 45000,
      createdDay: -14,
      notes: '',
      stage: 0,
      lock: false,
    },
    [['Pre-wedding', 3, '06:30', 'Kasauli hills', [1, 3]]],
    [
      ['Advance (50%)', 22500, -14, -14, 'UPI'],
      ['Shoot ke din (50%)', 22500, 3],
    ],
  );
  add(
    {
      client: 'Manpreet & Gurleen Sandhu',
      phone: '9815055667',
      city: 'Zirakpur',
      package: 'Silver: 1 din, 1 album',
      total: 140000,
      createdDay: -45,
      notes: 'Same din Mehra shaadi hai, crew dekhna.',
      stage: 0,
      lock: true,
    },
    [['Shaadi', 8, '12:00', 'Royal Palace, Zirakpur', [1, 5]]],
    [
      ['Advance (30%)', 42000, -45, -44, 'UPI'],
      ['Shaadi se pehle (40%)', 56000, -2],
      ['Delivery pe (30%)', 42000, 38],
    ],
  );
  add(
    {
      client: 'Pooja & Nikhil Bansal',
      phone: '9872066778',
      city: 'Panchkula',
      package: 'Gold: 3 din, 2 album, film',
      total: 275000,
      createdDay: -120,
      notes: 'Album lab se aa gaya, delivery baaki.',
      stage: 4,
      lock: true,
    },
    [
      ['Mehendi', -41, '15:00', 'Bansal residence', [1, 4]],
      ['Shaadi', -40, '19:00', 'Hotel Shivalikview', [1, 2, 4]],
    ],
    [
      ['Advance (30%)', 82500, -120, -119, 'UPI'],
      ['Shaadi se pehle (40%)', 110000, -47, -46, 'Bank'],
      ['Delivery pe (30%)', 82500, -3, -3, 'UPI'],
    ],
  );

  // Prototype stored crew "paid" as one number; here it's a payout record (linked to the Gill booking).
  const payouts: CrewPayout[] = crewDef.flatMap(([, , , , paid], i) =>
    paid > 0 ? [{ id: newId(), crewId: crew[i]!.id, bookingId: b2, amount: paid, date: d(-10) }] : [],
  );

  // Lead dates: the first muhurat date on/after N days from today (like the prototype's nm()).
  const nm = (n: number) => DEFAULT_MUHURAT.find((x) => x >= d(n)) ?? d(n);
  const leadDef: [string, string, YMD, string, number, string, number][] = [
    ['Tanvi Bhatia', '9888011122', nm(40), 'Haldi, Shaadi', 150000, 'Instagram', 0],
    ['Karan Sethi', '9888022233', nm(55), 'Sangeet, Shaadi, Reception', 250000, 'Referral (Mehra family)', 1],
    ['Ishita Goyal', '9888033344', d(110), 'Destination, 3 din', 400000, 'WedMeGood', 1],
    ['Rahul Chopra', '9888044455', d(35), 'Shaadi', 90000, 'Walk-in', 2],
    ['Meher Anand', '9888055566', d(30), 'Engagement', 40000, 'Instagram', 3],
  ];
  const leads: Lead[] = leadDef.map(([name, phone, date, evs, budget, source, stage]) => ({
    id: newId(),
    name,
    phone,
    date,
    events: evs,
    budget,
    source,
    stage,
    convertedBookingId: null,
  }));

  return {
    settings: {
      studio: 'Lens & Lights Studio',
      owner: 'Aryan',
      phone: '9800000000',
      upi: 'lensandlights@upi',
      split: '30-40-30',
      markup: 20,
      reminderTemplate: DEFAULT_REMINDER_TEMPLATE,
      quoteTemplate: DEFAULT_QUOTE_TEMPLATE,
      isSample: true,
    },
    bookings,
    events,
    milestones,
    crew,
    payouts,
    leads,
    muhurat: DEFAULT_MUHURAT.slice(),
  };
}
