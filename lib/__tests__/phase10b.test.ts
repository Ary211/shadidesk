import {
  firstName,
  graphError,
  incomingTexts,
  isStop,
  reminderText,
  rupees,
  shortDate,
  templatePayload,
  upiPayLink,
  waNumber,
} from '../../supabase/functions/_shared/autopilot';
import { checkAutopilotDays, describeDays, formatAutopilotDays, parseAutopilotDays, parseTasks, parseWaStatus, stepLabel } from '../autopilot';
import { makeBackup, parseBackup } from '../backup';
import { planReminders } from '../reminders';
import { buildSampleData } from '../sample';
import { booking, data, idGen, ms, TODAY } from './helpers';

describe('autopilot days', () => {
  test('parse: sorted, unique, signs ok; junk falls back to the default', () => {
    expect(parseAutopilotDays('7, -3, +3, 0, 3')).toEqual([-3, 0, 3, 7]);
    expect(parseAutopilotDays('abc')).toEqual([-3, 0, 3, 7]);
    expect(parseAutopilotDays('')).toEqual([-3, 0, 3, 7]);
    expect(parseAutopilotDays('-31')).toEqual([-3, 0, 3, 7]);
    expect(parseAutopilotDays('1 2 3 4 5 6 7')).toHaveLength(6);
    expect(parseAutopilotDays('-1,0,15').join(',')).toMatch(/^[+-]?\d{1,2}(,[+-]?\d{1,2}){0,5}$/); // same rule as the server check
  });
  test('check messages', () => {
    expect(checkAutopilotDays('-3, 0, 3, 7')).toBe('');
    expect(checkAutopilotDays('')).toMatch(/at least one/);
    expect(checkAutopilotDays('1,2,3,4,5,6,7')).toMatch(/At most 6/);
    expect(checkAutopilotDays('2.5')).toMatch(/Whole days/);
    expect(checkAutopilotDays('61')).toMatch(/Whole days/);
  });
  test('format + describe', () => {
    expect(formatAutopilotDays([-3, 0, 3, 7])).toBe('-3, 0, +3, +7');
    expect(describeDays([-3, 0, 3, 7])).toBe('3 days before, on the due date, 3 and 7 days after');
    expect(describeDays([-1, 1])).toBe('1 day before, 1 day after');
    expect(stepLabel(-3)).toBe('3 days before due');
    expect(stepLabel(0)).toBe('due today');
    expect(stepLabel(1)).toBe('1 day late');
  });
  test('server rows', () => {
    const t = parseTasks([{ id: 't', booking_id: 'b', milestone_id: 'm', client: 'A', phone: '9', label: 'L', amount: '500', due: '2027-01-01', step: 3, message: 'Hi' }]);
    expect(t[0]).toMatchObject({ id: 't', bookingId: 'b', amount: 500, step: 3, message: 'Hi' });
    expect(parseTasks(null)).toEqual([]);
    expect(parseWaStatus([{ connected: true, display_phone: '+91 98', template_name: 'payment_reminder', verify_token: 'v' }])).toMatchObject({
      connected: true,
      template: 'payment_reminder',
      webhookToken: 'v',
    });
    expect(parseWaStatus([])).toBeNull();
  });
});

describe('autopilot message (Edge Function helpers)', () => {
  const r = { client: 'Ananya Mehra', studio: 'Lens Studio', amount: 90000, label: 'Second instalment', due: '2027-03-10', link: 'https://rzp.io/i/x' };
  test('spec text', () => {
    expect(reminderText(r)).toBe(
      'Hi Ananya, a gentle reminder from Lens Studio: ₹90,000 for Second instalment is due on 10 Mar 2027. Pay here: https://rzp.io/i/x. Thank you!',
    );
    expect(reminderText({ ...r, link: '' })).not.toMatch(/Pay here/);
  });
  test('formatting', () => {
    expect(rupees(1234567)).toBe('₹12,34,567');
    expect(rupees(500)).toBe('₹500');
    expect(shortDate('2027-01-05')).toBe('5 Jan 2027');
    expect(firstName('  ')).toBe('there');
  });
  test('UPI + numbers', () => {
    expect(upiPayLink('lens@okhdfc', 'Lens Studio', 90000, 'Second')).toBe('upi://pay?pa=lens%40okhdfc&pn=Lens%20Studio&am=90000&cu=INR&tn=Second');
    expect(upiPayLink('bad', 'x', 1, 'y')).toBe('');
    expect(waNumber('098765 43210')).toBe('919876543210');
    expect(waNumber('+91 98765-43210')).toBe('919876543210');
    expect(waNumber('12345')).toBe('');
  });
  test('template: 6 body variables in order', () => {
    const p = templatePayload('919876543210', 'payment_reminder', 'en', r);
    expect(p.template.name).toBe('payment_reminder');
    expect(p.template.components[0]!.parameters.map((x) => x.text)).toEqual([
      'Ananya',
      'Lens Studio',
      '₹90,000',
      'Second instalment',
      '10 Mar 2027',
      'https://rzp.io/i/x',
    ]);
    expect(templatePayload('9', 't', 'en', { ...r, label: '', link: '' }).template.components[0]!.parameters.map((x) => x.text)).toContain(
      'Please contact the studio',
    );
  });
  test('webhook: STOP detection', () => {
    const body = {
      entry: [
        {
          changes: [
            {
              value: {
                metadata: { phone_number_id: '111' },
                messages: [
                  { from: '919876543210', type: 'text', text: { body: 'STOP' } },
                  { from: '919800000000', type: 'button', button: { text: 'Stop' } },
                  { from: '919811111111', type: 'image' },
                ],
              },
            },
          ],
        },
      ],
    };
    const got = incomingTexts(body);
    expect(got).toEqual([
      { phoneNumberId: '111', from: '919876543210', text: 'STOP' },
      { phoneNumberId: '111', from: '919800000000', text: 'Stop' },
    ]);
    expect(incomingTexts({})).toEqual([]);
    expect(['STOP', ' stop! ', 'Band karo', 'unsubscribe'].every(isStop)).toBe(true);
    expect(['stop sending later', 'ok', 'thanks'].some(isStop)).toBe(false);
    expect(graphError({ error: { code: 131026, message: 'Undeliverable' } })).toBe('131026 Undeliverable');
  });
});

describe('autopilot on the phone', () => {
  const now = new Date(2026, 11, 3, 12, 0);
  const d = data({
    bookings: [booking({ id: 'b1' }), booking({ id: 'b2', client: 'Off Client', autopilot: false })],
    milestones: [ms({ id: 'a', bookingId: 'b1', due: '2026-12-05' }), ms({ id: 'b', bookingId: 'b2', due: '2026-12-05' })],
  });
  test('local payment reminders skip autopilot bookings only when autopilot runs on the server', () => {
    const pay = (autopilot: boolean) =>
      planReminders({ now, office: d, autopilot })
        .map((x) => x.key)
        .filter((k) => k.startsWith('pay:'));
    expect(pay(false)).toEqual(['pay:a', 'pay:b']);
    expect(pay(true)).toEqual(['pay:b']);
  });
  test('backup keeps the switch and the days', () => {
    const s = buildSampleData(TODAY, idGen('s'));
    const b0 = { ...s.bookings[0]!, autopilot: false };
    const file = makeBackup({ ...s, bookings: [b0], settings: { ...s.settings, autopilotDays: '-1,0,5' } }, 'x');
    const r = parseBackup(JSON.stringify(file), TODAY, idGen('n'));
    if (!r.ok) throw new Error(r.error);
    expect(r.data.bookings[0]!.autopilot).toBe(false);
    expect(r.data.settings.autopilotDays).toBe('-1,0,5');
    // Old files without the fields: autopilot on, default days.
    const old = JSON.parse(JSON.stringify(file));
    delete old.data.bookings[0].autopilot;
    delete old.data.settings.autopilotDays;
    const r2 = parseBackup(JSON.stringify(old), TODAY, idGen('n'));
    if (!r2.ok) throw new Error(r2.error);
    expect(r2.data.bookings[0]!.autopilot).toBe(true);
    expect(r2.data.settings.autopilotDays).toBe('-3,0,3,7');
  });
});
