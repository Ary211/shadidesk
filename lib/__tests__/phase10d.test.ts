import { shareStatusText, stageText, statusLink } from '../statusLink';

const TOKEN = 'ab'.repeat(32);

describe('client status link', () => {
  test('link keeps the secret after #', () => {
    const l = statusLink('https://me.github.io/shadidesk/status.html', 'https://abc.supabase.co/', 'anon-key', TOKEN);
    expect(l.startsWith('https://me.github.io/shadidesk/status.html#')).toBe(true);
    const q = new URLSearchParams(l.split('#')[1]);
    expect(q.get('t')).toBe(TOKEN);
    expect(q.get('u')).toBe('https://abc.supabase.co');
    expect(q.get('k')).toBe('anon-key');
    expect(l.split('#')[0]).not.toContain(TOKEN);
  });
  test('no page or bad token: no link', () => {
    expect(statusLink('', 'https://x', 'k', TOKEN)).toBe('');
    expect(statusLink('https://p/status.html', 'https://x', 'k', 'short')).toBe('');
  });
  test('messages (English)', () => {
    expect(shareStatusText('Ananya Mehra', 'L')).toBe('Hi Ananya, track your photos here: L');
    expect(stageText('Ananya Mehra', 5, 'L')).toBe('Hi Ananya, your album is now at the "Album print" stage. Track here: L');
    expect(stageText('Ananya', 6, '')).toBe('Hi Ananya, your photos are delivered! 🎉');
  });
});
