/** Shot list templates per event type. Studio can override; otherwise these defaults are used. */
import type { Data, EventType, WeddingEvent } from './types';

export const DEFAULT_SHOTS: Record<EventType, string[]> = {
  Roka: ['Both families arriving', 'Shagun thali', 'Tilak / roka ritual', 'Couple with elders', 'Family group photo'],
  Engagement: ['Venue decor', 'Rings close-up', 'Ring exchange', 'Couple portraits', 'Cake / dance', 'Both families group'],
  Haldi: ['Haldi setup + decor', 'Bride / groom entry', 'Haldi being applied (close-ups)', 'Family fun candids', 'Portrait after haldi'],
  Mehendi: [
    'Mehendi design close-up',
    'Bride portraits',
    'Friends dancing',
    'Mehendi artist at work',
    "Groom's name hidden in design (detail)",
  ],
  Sangeet: ['Stage + lights', 'Couple entry', 'Every performance', 'Family dance', 'Crowd reactions', 'Couple dance'],
  Wedding: [
    'Getting ready: bride',
    'Getting ready: groom + sehra',
    'Baraat',
    'Milni',
    'Varmala',
    'Pheras / Laavan (each one)',
    'Sindoor + mangalsutra',
    'Vidaai',
    'Couple portraits',
    'Both families group',
    'Decor + details',
  ],
  Reception: ['Venue + stage decor', 'Couple entry', 'Guests on stage (every group)', 'Couple portraits', 'Cake cutting', 'First dance'],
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
