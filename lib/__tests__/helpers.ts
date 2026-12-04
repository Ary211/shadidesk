import { emptyData } from '../sample';
import { BOOKING_EXTRAS, type Booking, Crew, Data, Milestone, WeddingEvent } from '../types';

export const TODAY = '2026-12-03';

export function idGen(prefix = 'id'): () => string {
  let n = 0;
  return () => `${prefix}${++n}`;
}

export function booking(p: Partial<Booking> = {}): Booking {
  return {
    ...BOOKING_EXTRAS,
    id: 'b1',
    client: 'Test Client',
    phone: '9876543210',
    city: 'Delhi',
    package: 'Gold',
    total: 100000,
    created: '2026-11-01',
    notes: '',
    stage: 0,
    lock: true,
    ...p,
  };
}

export function ms(p: Partial<Milestone> = {}): Milestone {
  return { id: 'm1', bookingId: 'b1', label: 'Advance', amount: 30000, due: TODAY, paid: false, paidOn: '', mode: '', receiptNo: '', ...p };
}

export function ev(p: Partial<WeddingEvent> = {}): WeddingEvent {
  return { id: 'e1', bookingId: 'b1', type: 'Wedding', date: TODAY, time: '18:00', venue: '', crew: [], done: false, ...p };
}

export function crew(p: Partial<Crew> = {}): Crew {
  return { id: 'c1', name: 'Rohit Sharma', role: 'Candid', rate: 5000, phone: '9876500011', ...p };
}

export function data(p: Partial<Data> = {}): Data {
  return { ...emptyData(), ...p };
}
