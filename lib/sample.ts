/**
 * Built-in sample data (from the prototype), with dates relative to `today`
 * so it always looks alive: some payments overdue, a crew clash, a locked album, etc.
 */
import { addDays } from './dates';
import {
  BOOKING_EXTRAS,
  type Booking,
  type Crew,
  type CrewPayout,
  type Data,
  type EventType,
  type Expense,
  type ExpenseCategory,
  type IdGen,
  type LabOrder,
  type Lead,
  type Milestone,
  type Package,
  type PaymentMode,
  type Settings,
  SETTINGS_EXTRAS,
  type WeddingEvent,
  type YMD,
  PACKAGE_EXTRAS,
} from './types';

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
    studio: 'My Studio',
    owner: '',
    phone: '',
    upi: '',
    split: '30-40-30',
    markup: 15,
    reminderTemplate: DEFAULT_REMINDER_TEMPLATE,
    quoteTemplate: DEFAULT_QUOTE_TEMPLATE,
    isSample: false,
    ...SETTINGS_EXTRAS,
  };
}

export function emptyData(settings: Settings = defaultSettings(), muhurat: YMD[] = DEFAULT_MUHURAT.slice()): Data {
  return {
    settings,
    bookings: [],
    events: [],
    milestones: [],
    payments: [],
    crew: [],
    payouts: [],
    leads: [],
    muhurat,
    muhuratOverrides: [],
    packages: [],
    expenses: [],
    labOrders: [],
    contracts: [],
    shotTemplates: [],
    shotDone: [],
    quotes: [],
  };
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

  const pkgDef: [string, string, string, number][] = [
    ['Silver', 'Haldi/Roka, Wedding', 'Candid + traditional photos\n1 album (40 pages)\nHighlight film (3-4 min)', 140000],
    [
      'Gold',
      'Haldi, Sangeet, Wedding, Reception',
      'Candid + traditional photos\n2 albums (60 pages)\nCinematic film + teaser\nDrone (1 event)',
      300000,
    ],
    ['Destination', '2-3 days, all events', 'Full team travel\n2 albums\nCinematic film + reels', 400000],
    ['Pre-wedding', '1-day shoot, 2 locations', '50 edited photos\n1 reel (60 sec)', 45000],
  ];
  const packages: Package[] = pkgDef.map(([name, evs, deliverables, price]) => ({ ...PACKAGE_EXTRAS, id: newId(), name, events: evs, deliverables, price }));
  const P = (name: string) => packages.find((p) => p.name === name)!.id;

  const bookings: Booking[] = [];
  const events: WeddingEvent[] = [];
  const milestones: Milestone[] = [];

  type Ev = [EventType, number, string, string, number[]];
  type Ms = [string, number, number, number?, PaymentMode?];
  type NewB = Omit<Booking, 'id' | 'created' | keyof typeof BOOKING_EXTRAS> & Partial<Booking> & { createdDay: number };
  const add = (b: NewB, evs: Ev[], mss: Ms[]): string => {
    const id = newId();
    const { createdDay, ...rest } = b;
    bookings.push({ ...BOOKING_EXTRAS, id, created: d(createdDay), ...rest });
    for (const [type, day, time, venue, cr] of evs) {
      events.push({ id: newId(), bookingId: id, type, date: d(day), time, venue, crew: cr.map(C), done: day < 0 });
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
        receiptNo: '',
      });
    }
    return id;
  };

  const b1 = add(
    {
      client: 'Ananya Mehra & Kabir Kapoor',
      phone: '9810011223',
      city: 'Chandigarh',
      package: 'Gold: 4 days, 2 albums, film',
      total: 320000,
      createdDay: -60,
      notes: 'Drone needed at Sangeet. Bride-side contact: Mrs. Mehra.',
      stage: 0,
      lock: true,
      packageId: P('Gold'),
    },
    [
      ['Haldi', 6, '10:00', 'Mehra residence, Sector 8', [4]],
      ['Sangeet', 7, '19:00', 'Hotel Mountview', [1, 2, 3]],
      ['Wedding', 8, '18:00', 'Forest Hill Resort', [1, 2, 4]],
      ['Reception', 9, '20:00', 'Taj Chandigarh', [2, 4]],
    ],
    [
      ['Advance (30%)', 96000, -60, -58, 'UPI'],
      ['Before wedding (40%)', 128000, 1],
      ['On delivery (30%)', 96000, 40],
    ],
  );
  const b2 = add(
    {
      client: 'Harpreet & Jaskaran Gill',
      phone: '9814022334',
      city: 'Mohali',
      package: 'Silver: 2 days, 1 album',
      total: 185000,
      createdDay: -90,
      notes: 'Wants more family photos in the album.',
      stage: 2,
      lock: true,
      packageId: P('Silver'),
    },
    [
      ['Roka', -20, '12:00', 'Gill farmhouse', [4]],
      ['Wedding', -12, '11:00', 'Gurdwara Sahib, Phase 3B2', [1, 2, 4]],
    ],
    [
      ['Advance (30%)', 55500, -90, -89, 'UPI'],
      ['Before wedding (40%)', 74000, -19, -18, 'Cash'],
      ['On delivery (30%)', 55500, -5],
    ],
  );
  add(
    {
      client: 'Sneha Reddy & Arjun Rao',
      phone: '9849033445',
      city: 'Hyderabad',
      package: 'Destination: 2 days, film, album',
      total: 260000,
      createdDay: -30,
      notes: 'Travel and stay paid by the client.',
      stage: 0,
      lock: true,
      packageId: P('Destination'),
      gst: true,
      igst: true,
    },
    [
      ['Mehendi', 20, '16:00', 'Taj Falaknuma', [1]],
      ['Wedding', 21, '07:00', 'Taj Falaknuma', [1, 2, 3]],
    ],
    [
      ['Advance (30%)', 78000, -30, -29, 'Bank'],
      ['Before wedding (40%)', 104000, 5],
      ['On delivery (30%)', 78000, 51],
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
      packageId: P('Pre-wedding'),
    },
    [['Pre-wedding', 3, '06:30', 'Kasauli hills', [1, 3]]],
    [
      ['Advance (50%)', 22500, -14, -14, 'UPI'],
      ['On shoot day (50%)', 22500, 3],
    ],
  );
  add(
    {
      client: 'Manpreet & Gurleen Sandhu',
      phone: '9815055667',
      city: 'Zirakpur',
      package: 'Silver: 1 day, 1 album',
      total: 140000,
      createdDay: -45,
      notes: 'Mehra wedding is the same day, check crew.',
      stage: 0,
      lock: true,
    },
    [['Wedding', 8, '12:00', 'Royal Palace, Zirakpur', [1, 5]]],
    [
      ['Advance (30%)', 42000, -45, -44, 'UPI'],
      ['Before wedding (40%)', 56000, -2],
      ['On delivery (30%)', 42000, 38],
    ],
  );
  const b6 = add(
    {
      client: 'Pooja & Nikhil Bansal',
      phone: '9872066778',
      city: 'Panchkula',
      package: 'Gold: 3 days, 2 albums, film',
      total: 275000,
      createdDay: -120,
      notes: 'Album back from lab, delivery pending.',
      galleryLink: 'https://www.samaro.app/g/bansal-wedding',
      stage: 5,
      lock: true,
      gst: true,
    },
    [
      ['Mehendi', -41, '15:00', 'Bansal residence', [1, 4]],
      ['Wedding', -40, '19:00', 'Hotel Shivalikview', [1, 2, 4]],
    ],
    [
      ['Advance (30%)', 82500, -120, -119, 'UPI'],
      ['Before wedding (40%)', 110000, -47, -46, 'Bank'],
      ['On delivery (30%)', 82500, -3, -3, 'UPI'],
    ],
  );

  // Prototype stored crew "paid" as one number; here it's a payout record (linked to the Gill booking).
  const payouts: CrewPayout[] = crewDef.flatMap(([, , , , paid], i) =>
    paid > 0 ? [{ id: newId(), crewId: crew[i]!.id, bookingId: b2, amount: paid, date: d(-10), eventId: null, mode: 'UPI' as const }] : [],
  );

  const expDef: [string, ExpenseCategory, number, number, string][] = [
    [b2, 'Travel', 2500, -12, 'Car + fuel'],
    [b2, 'Album/Lab', 9000, -4, '1 album print'],
    [b6, 'Freelancer', 6000, -40, 'Extra candid (Wedding)'],
    [b6, 'Album/Lab', 16000, -8, '2 albums print'],
    [b6, 'Equipment rent', 3500, -41, 'Gimbal + lights'],
  ];
  const expenses: Expense[] = expDef.map(([bookingId, category, amount, day, note]) => ({
    id: newId(),
    bookingId,
    category,
    amount,
    date: d(day),
    note,
  }));

  const labOrders: LabOrder[] = [
    {
      id: newId(),
      bookingId: b6,
      lab: 'Classic Album Lab, Ludhiana',
      item: '2 albums 12x36',
      sent: d(-20),
      expected: d(-6),
      received: d(-5),
      note: '',
    },
    {
      id: newId(),
      bookingId: b6,
      lab: 'Classic Album Lab, Ludhiana',
      item: 'Canvas 24x36 (gift)',
      sent: d(-15),
      expected: d(-2),
      received: '',
      note: 'Call and follow up',
    },
  ];

  // Lead dates: the first muhurat date on/after N days from today (like the prototype's nm()).
  const nm = (n: number) => DEFAULT_MUHURAT.find((x) => x >= d(n)) ?? d(n);
  const leadDef: [string, string, YMD, string, number, string, number][] = [
    ['Tanvi Bhatia', '9888011122', nm(40), 'Haldi, Wedding', 150000, 'Instagram', 0],
    ['Karan Sethi', '9888022233', nm(55), 'Sangeet, Wedding, Reception', 250000, 'Referral (Mehra family)', 1],
    ['Ishita Goyal', '9888033344', d(110), 'Destination, 3 days', 400000, 'WedMeGood', 1],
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
    packageId: null,
  }));
  leads[1]!.packageId = P('Gold');
  leads[2]!.packageId = P('Destination');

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
      ...SETTINGS_EXTRAS,
      gstin: '03ABCDE1234F1Z5',
      address: 'SCO 12, Sector 17, Chandigarh',
      reviewLink: 'https://g.page/r/lens-and-lights/review',
    },
    bookings,
    events,
    milestones,
    payments: [],
    crew,
    payouts,
    leads,
    muhurat: DEFAULT_MUHURAT.slice(),
    muhuratOverrides: [],
    packages,
    expenses,
    labOrders,
    contracts: [
      {
        id: newId(),
        bookingId: b1,
        terms: 'Agreement between Lens & Lights Studio and Ananya Mehra & Kabir Kapoor. (Sample)',
        created: d(-59) + 'T10:00:00.000Z',
        acceptedAt: d(-58) + 'T15:30:00.000Z',
        acceptedName: 'Ananya Mehra',
        quoteId: null,
        acceptedIp: '',
        acceptedDevice: '',
      },
    ],
    shotTemplates: [],
    shotDone: [],
    quotes: [],
  };
}
