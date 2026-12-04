/** Shot list templates per event type. Studio can override; otherwise these defaults are used. */
import type { Data, EventType, WeddingEvent } from './types';

export const DEFAULT_SHOTS: Record<EventType, string[]> = {
  Roka: ['Dono families entry', 'Shagun ki thali', 'Tilak / roka rasam', 'Couple ke saath elders', 'Family group photo'],
  Engagement: ['Venue decor', 'Rings close-up', 'Ring exchange', 'Couple portraits', 'Cake / dance', 'Dono families group'],
  Haldi: [
    'Haldi setup + decor',
    'Dulhan/dulha ki entry',
    'Haldi lagate hue (close-ups)',
    'Family masti candids',
    'Haldi baad couple/solo portrait',
  ],
  Mehendi: ['Mehendi design close-up', 'Dulhan portraits', 'Friends dance', 'Mehendi artist kaam karte hue', 'Naam chhupa hai? (detail)'],
  Sangeet: ['Stage + lights', 'Couple entry', 'Har performance', 'Family dance', 'Crowd reactions', 'Couple dance'],
  Shaadi: [
    'Getting ready: dulhan',
    'Getting ready: dulha + sehra',
    'Baraat',
    'Milni',
    'Var mala',
    'Pheras / Laavan (har ek)',
    'Sindoor + mangalsutra',
    'Vidaai',
    'Couple portraits',
    'Dono families group',
    'Decor + details',
  ],
  Reception: ['Venue + stage decor', 'Couple entry', 'Stage pe guests (har group)', 'Couple portraits', 'Cake cutting', 'First dance'],
  'Pre-wedding': [
    'Location 1: wide + candid',
    'Location 2: outfit change',
    'Golden hour portraits',
    'Drone shots',
    'Reel clips (vertical)',
  ],
};

const lines = (t: string) => [
  ...new Set(
    t
      .split('\n')
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];

export function shotList(data: Pick<Data, 'shotTemplates'>, type: EventType): string[] {
  const t = data.shotTemplates.find((x) => x.eventType === type);
  return t && lines(t.items).length ? lines(t.items) : DEFAULT_SHOTS[type];
}

export function isCustomTemplate(data: Pick<Data, 'shotTemplates'>, type: EventType): boolean {
  return data.shotTemplates.some((x) => x.eventType === type && lines(x.items).length > 0);
}

/** Done count only counts items still in the list (renaming an item resets it). */
export function shotProgress(
  data: Pick<Data, 'shotTemplates' | 'shotDone'>,
  e: WeddingEvent,
): { done: number; total: number; doneSet: Set<string> } {
  const list = shotList(data, e.type);
  const doneSet = new Set(data.shotDone.filter((d) => d.eventId === e.id).map((d) => d.item));
  return { done: list.filter((x) => doneSet.has(x)).length, total: list.length, doneSet };
}
