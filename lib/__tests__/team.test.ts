import { activityText, byDate, inviteState, parseActivity, parseAssignments, parseDeliveries, parseInvites, parseTeam } from '../team';

describe('crew assignments', () => {
  test('parse + group (junk-safe, old event names normalized)', () => {
    const rows = [
      { studio_id: 's', studio: 'Lens', event_id: 'e2', type: 'Shaadi', date: '2026-12-11', time: '18:00', venue: 'V', client: 'C', client_phone: '98', city: 'X', done: true, crew: ['A', null], shots: ['s1'] },
      { event_id: 'e1', type: 'Haldi', date: '2026-12-09', time: '10:00', client: 'C' },
      { event_id: 'e3', type: 'Mehendi', date: '2026-12-09', time: '16:00', client: 'D' },
      { nothing: true },
      null,
    ];
    const a = parseAssignments(rows);
    expect(a.map((x) => x.eventId)).toEqual(['e1', 'e3', 'e2']);
    expect(a[2]).toMatchObject({ type: 'Wedding', phone: '98', done: true, crew: ['A'], studio: 'Lens' });
    expect(a[0]!.shots).toEqual([]);
    expect(byDate(a).map(([d, l]) => [d, l.length])).toEqual([
      ['2026-12-09', 2],
      ['2026-12-11', 1],
    ]);
    expect(parseAssignments('nope')).toEqual([]);
  });

  test('a row never carries money even if the server sent extra columns', () => {
    const [a] = parseAssignments([{ event_id: 'e', date: '2026-12-01', total: 500000, amount: 1 }]);
    expect(Object.keys(a!)).not.toContain('total');
    expect(JSON.stringify(a)).not.toContain('500000');
  });
});

test('editor deliveries: clamp stage, pending first', () => {
  const d = parseDeliveries([
    { booking_id: 'b2', stage: 5, last_event: '2026-11-01' },
    { booking_id: 'b1', stage: 1, last_event: '2026-11-20', client: 'X', client_phone: '9', total: 9 },
    { booking_id: 'b3', stage: 99 },
    {},
  ]);
  expect(d.map((x) => [x.bookingId, x.stage])).toEqual([
    ['b1', 1],
    ['b2', 5],
    ['b3', 6], // clamped to Delivered (7 stages since phase 9b)
  ]);
  expect(JSON.stringify(d)).not.toContain('total');
});

test('team, invites, unknown roles fall back to the least access', () => {
  expect(parseTeam([{ member_id: 'm', user_id: 'u', full_name: 'A', email: 'a@b.co', role: 'god', crew_id: null }])[0]).toMatchObject({ role: 'crew', crewId: null });
  expect(parseInvites([{ id: 'i', email: 'x@y.in', role: 'editor', crew_id: 'c', expires_at: '2026-12-10T00:00:00Z' }])[0]).toMatchObject({ role: 'editor', crewId: 'c' });
});

test('invite expiry label', () => {
  const now = new Date('2026-12-04T00:00:00Z');
  expect(inviteState('2026-12-11T00:00:00Z', now)).toEqual({ expired: false, label: 'Expires in 7 days' });
  expect(inviteState('2026-12-05T01:00:00Z', now)).toEqual({ expired: false, label: 'Expires in 2 days' });
  expect(inviteState('2026-12-10T23:59:00Z', now)).toEqual({ expired: false, label: 'Expires in 7 days' });
  expect(inviteState('2026-12-04T03:00:00Z', now)).toEqual({ expired: false, label: 'Expires in 3 hours' });
  expect(inviteState('2026-12-03T00:00:00Z', now).expired).toBe(true);
  expect(inviteState('junk', now).expired).toBe(true);
});

test('activity', () => {
  const [a] = parseActivity([{ id: '1', user_id: 'u', action: 'marked_paid', summary: 'X · Advance · ₹50,000 (UPI)', created_at: '2026-12-04T10:00:00Z' }]);
  expect(activityText(a!.action)).toBe('marked paid');
  expect(activityText('something_new')).toBe('something new');
});
