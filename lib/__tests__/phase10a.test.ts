/** Phase 10a: plans (feature gating in the UI) and Crew Network helpers + push helpers. Server rules: supabase/tests. */
import { deadTokens, pushMessages, sameSecret } from '../../supabase/functions/_shared/push';
import { checkSignUp, hasErrors, type SignUpForm } from '../auth';
import {
  canCancel,
  canRate,
  checkProfile,
  confirmText,
  currentRate,
  hireableEvents,
  nextDayStatus,
  parseDays,
  parseFound,
  parseInbox,
  parseSent,
  profileArgs,
  profileToForm,
  type ProfileForm,
  ratingText,
  searchDates,
  sortInbox,
  timeLeft,
} from '../network';
import { FREE_PLAN, hasFeature, parsePlan } from '../plans';

describe('plans', () => {
  it('Free has no Pro features; Pro has them', () => {
    expect(hasFeature(FREE_PLAN, 'crew_network')).toBe(false);
    const pro = parsePlan([{ plan: 'pro', valid_until: '2027-01-31', features: ['autopilot', 'crew_network', 'bogus'], requested: false }]);
    expect(pro.plan).toBe('pro');
    expect(pro.validUntil).toBe('2027-01-31');
    expect(pro.features).toEqual(['autopilot', 'crew_network']);
    expect(hasFeature(pro, 'crew_network')).toBe(true);
    expect(hasFeature(pro, 'date_hold')).toBe(false);
  });
  it('anything odd is Free (the server decides anyway)', () => {
    expect(parsePlan(null)).toEqual(FREE_PLAN);
    expect(parsePlan([{ plan: 'gold', features: ['autopilot'] }]).features).toEqual([]);
    expect(parsePlan({ plan: 'free', features: ['autopilot'], requested: true })).toEqual({ ...FREE_PLAN, requested: true });
    expect(hasFeature(null, 'autopilot')).toBe(false);
  });
});

describe('sign up as freelancer', () => {
  const base: SignUpForm = {
    fullName: 'Ravi Kumar',
    email: 'ravi@x.in',
    password: 'longpassword',
    confirm: 'longpassword',
    joining: false,
    freelancer: true,
    studioName: '',
    city: 'Mohali',
    phone: '98111 11111',
  };
  it('needs city + phone but no studio name', () => {
    expect(hasErrors(checkSignUp(base))).toBe(false);
    expect(checkSignUp({ ...base, city: '' }).city).toBeTruthy();
    expect(checkSignUp({ ...base, freelancer: false }).studioName).toBeTruthy();
  });
});

describe('freelancer profile', () => {
  const good: ProfileForm = {
    ...profileToForm(null, { name: 'Ravi', city: 'Mohali', phone: '9811111111' }),
    roles: ['Candid'],
    experience: '4',
    rateMin: '6,000',
    rateMax: '9000',
    portfolio: 'https://instagram.com/ravi\n\nhttps://youtu.be/abc',
    languages: 'Hindi, Punjabi, Hindi',
  };
  it('accepts a good profile and builds clean arguments', () => {
    expect(checkProfile(good)).toEqual({});
    const a = profileArgs(good);
    expect(a.p_rate_min).toBe(6000);
    expect(a.p_portfolio).toEqual(['https://instagram.com/ravi', 'https://youtu.be/abc']);
    expect(a.p_languages).toEqual(['Hindi', 'Punjabi']);
    expect(a.p_phone).toBe('9811111111');
  });
  it('flags bad fields', () => {
    expect(checkProfile({ ...good, roles: [] }).roles).toBeTruthy();
    expect(checkProfile({ ...good, rateMin: '9000', rateMax: '5000' }).rateMax).toBeTruthy();
    expect(checkProfile({ ...good, portfolio: 'http://insecure.in' }).portfolio).toBeTruthy();
    expect(checkProfile({ ...good, portfolio: 'https://a.in\nhttps://b.in\nhttps://c.in\nhttps://d.in\nhttps://e.in\nhttps://f.in' }).portfolio).toMatch(/5/);
    expect(checkProfile({ ...good, phone: '12345' }).phone).toBeTruthy();
    expect(checkProfile({ ...good, experience: '99' }).experience).toBeTruthy();
  });
});

describe('requests', () => {
  const raw = (o: Record<string, unknown>) => ({
    id: 'r',
    date: '2027-02-10',
    event_type: 'Wedding',
    venue_area: 'Sector 17',
    call_time: '6 pm',
    role: 'Candid',
    offered_rate: '7000',
    counter_rate: null,
    agreed_rate: null,
    status: 'open',
    expires_at: '2027-02-01T10:00:00Z',
    rated: false,
    ...o,
  });
  it('parses both sides; unknown status counts as cancelled', () => {
    const [i] = parseInbox([raw({ studio: 'A', studio_phone: '', studio_rating: '4.5', studio_ratings: 2, note: 'x' })]);
    expect(i!.offeredRate).toBe(7000);
    expect(i!.studioRating).toBe(4.5);
    const [s] = parseSent([raw({ name: 'Ravi', phone: '', verified: true, freelancer_id: 'f', event_id: 'e', status: 'weird' })]);
    expect(s!.status).toBe('cancelled');
    expect(s!.verified).toBe(true);
    expect(parseSent('nope')).toEqual([]);
  });
  it('current rate: agreed > counter > offered', () => {
    const [s] = parseSent([raw({ counter_rate: 8000 })]);
    expect(currentRate(s!)).toBe(8000);
    expect(currentRate({ ...s!, agreedRate: 7500 })).toBe(7500);
  });
  it('time left, rate and cancel rules', () => {
    const now = new Date('2027-02-01T05:00:00Z');
    expect(timeLeft('2027-02-01T10:00:00Z', now)).toBe('5 h left');
    expect(timeLeft('2027-02-01T05:20:00Z', now)).toBe('20 min left');
    expect(timeLeft('2027-02-01T04:00:00Z', now)).toBe('');
    const [s] = parseSent([raw({ status: 'accepted', agreed_rate: 7000 })]);
    expect(canRate(s!, '2027-02-09')).toBe(false);
    expect(canRate(s!, '2027-02-10')).toBe(true);
    expect(canRate({ ...s!, rated: true }, '2027-02-11')).toBe(false);
    expect(canCancel(s!, '2027-02-10')).toBe(true);
    expect(canCancel(s!, '2027-02-11')).toBe(false);
    expect(canCancel({ ...s!, status: 'declined' }, '2027-01-01')).toBe(false);
  });
  it('sorts: waiting on me first, then upcoming confirmed, then the rest', () => {
    const list = parseSent([
      raw({ id: 'old', status: 'declined', date: '2027-03-01' }),
      raw({ id: 'conf', status: 'accepted', date: '2027-02-20' }),
      raw({ id: 'ctr', status: 'countered', date: '2027-04-01' }),
    ]);
    expect(sortInbox(list, '2027-02-01', 'countered').map((r) => r.id)).toEqual(['ctr', 'conf', 'old']);
  });
  it('WhatsApp confirm text has the details, not the client', () => {
    const [s] = parseSent([raw({ name: 'Ravi Kumar', status: 'accepted', agreed_rate: 8000 })]);
    const t = confirmText(s!, 'Studio A');
    expect(t).toContain('Ravi ji');
    expect(t).toContain('₹8,000');
    expect(t).toContain('Sector 17');
  });
  it('ratings show average + count, or New', () => {
    expect(ratingText(null, 0)).toBe('New');
    expect(ratingText(4.25, 3)).toBe('★ 4.3 (3)');
    expect(parseFound([{ freelancer_id: 'f', name: 'R', roles: ['Candid', 'Chef'], rating: null, ratings: 0 }])[0]!.roles).toEqual(['Candid']);
  });
});

describe('availability + events', () => {
  it('day taps cycle free -> busy -> tentative -> free', () => {
    expect(nextDayStatus('free')).toBe('busy');
    expect(nextDayStatus('busy')).toBe('tentative');
    expect(nextDayStatus('tentative')).toBe('free');
  });
  it('parses days, dropping junk', () => {
    expect(parseDays([{ date: '2027-01-01', status: 'busy', booked: true }, { date: 'x', status: 'busy' }, { date: '2027-01-02', status: 'free' }])).toEqual([
      { date: '2027-01-01', status: 'busy', booked: true },
    ]);
  });
  it('search dates: unique, sorted, max 10', () => {
    expect(searchDates('2027-01-05', ['2027-01-03', '2027-01-05', 'bad' as never])).toEqual(['2027-01-03', '2027-01-05']);
    expect(searchDates('', [])).toEqual([]);
  });
  it('only upcoming events can be hired for', () => {
    const ev = [
      { id: 'a', date: '2027-01-10' },
      { id: 'b', date: '2026-12-01' },
      { id: 'c', date: '2026-12-04' },
      { id: 'd', date: '' },
    ];
    expect(hireableEvents(ev as never[], '2026-12-04').map((e: { id: string }) => e.id)).toEqual(['c', 'a']);
  });
});

describe('push dispatch helpers', () => {
  const row = (i: number, token = `ExponentPushToken[abcdefghij${i}]`) => ({ id: String(i), token, title: 'T', body: 'B', route: '/freelancer' });
  it('chunks by 100, drops bad tokens, blanks odd routes', () => {
    const rows = [...Array.from({ length: 150 }, (_, i) => row(i)), row(999, 'junk'), { ...row(1000), route: 'https://evil.example' }];
    const chunks = pushMessages(rows);
    expect(chunks.map((c) => c.length)).toEqual([100, 51]);
    expect(chunks[1]!.at(-1)!.data.route).toBe('');
    expect(chunks[0]![0]!.data.route).toBe('/freelancer');
  });
  it('finds tokens Expo says are gone', () => {
    const [chunk] = pushMessages([row(1), row(2)]);
    expect(deadTokens(chunk!, { data: [{ status: 'ok' }, { status: 'error', details: { error: 'DeviceNotRegistered' } }] })).toEqual([
      'ExponentPushToken[abcdefghij2]',
    ]);
    expect(deadTokens(chunk!, null)).toEqual([]);
  });
  it('cron secret compare', () => {
    expect(sameSecret('abc', 'abc')).toBe(true);
    expect(sameSecret('abc', 'abd')).toBe(false);
    expect(sameSecret('', '')).toBe(false);
  });
});
