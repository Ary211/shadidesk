import {
  checkLogin,
  checkSignUp,
  friendlyAuthError,
  hasErrors,
  isOffice,
  parseAuthLink,
  pickStudio,
  type SignUpForm,
  type StudioRef,
  tenDigitPhone,
  toStudioRefs,
} from '../auth';

const good: SignUpForm = {
  fullName: 'Aman Singh',
  email: ' Studio@Gmail.com ',
  password: 'secret123',
  confirm: 'secret123',
  joining: false,
  studioName: 'Lens Craft',
  city: 'Mohali',
  phone: '+91 98765-43210',
};

describe('sign-up checks', () => {
  it('accepts a complete form', () => expect(hasErrors(checkSignUp(good))).toBe(false));
  it('flags each bad field', () => {
    const e = checkSignUp({ ...good, fullName: ' ', email: 'x@y', password: 'short', confirm: 'other', studioName: '', city: '', phone: '12345' });
    expect(Object.keys(e).sort()).toEqual(['city', 'confirm', 'email', 'fullName', 'password', 'phone', 'studioName']);
  });
  it('password needs 8 characters', () => {
    expect(checkSignUp({ ...good, password: '1234567', confirm: '1234567' }).password).toBeTruthy();
    expect(checkSignUp({ ...good, password: '12345678', confirm: '12345678' }).password).toBeUndefined();
  });
  it('team members joining by invite skip studio fields', () => {
    expect(hasErrors(checkSignUp({ ...good, joining: true, studioName: '', city: '', phone: '' }))).toBe(false);
  });
  it('login needs email and password', () => {
    expect(checkLogin('a@b.co', '')).toEqual({ password: 'Enter your password' });
    expect(hasErrors(checkLogin('a@b.co', 'x'))).toBe(false);
  });
});

describe('tenDigitPhone', () => {
  it.each([
    ['9876543210', '9876543210'],
    ['+91 98765 43210', '9876543210'],
    ['919876543210', '9876543210'],
    ['09876543210', '9876543210'],
    ['98765', ''],
    ['1234567890', ''], // Indian mobiles start 6-9
  ])('%s -> %s', (i, o) => expect(tenDigitPhone(i)).toBe(o));
});

describe('friendlyAuthError', () => {
  it.each([
    ['Invalid login credentials', 'Wrong email or password.'],
    ['User already registered', 'This email is already registered. Log in instead.'],
    ['Email not confirmed', 'Email not verified yet. Open the link we sent to your email first.'],
    ['TypeError: Network request failed', 'No internet connection. Try again when you are online.'],
    ['For security purposes, you can only request this after 42 seconds.', 'Too many tries. Please wait a minute and try again.'],
    ['Email link is invalid or has expired', 'This link has expired. Ask for a new one.'],
  ])('%s', (raw, msg) => expect(friendlyAuthError(new Error(raw))).toBe(msg));
  it('never echoes unknown server text (could hold personal data)', () =>
    expect(friendlyAuthError(new Error('weird thing for a@b.com'))).toBe('Something went wrong. Please try again.'));
});

describe('parseAuthLink', () => {
  it('reads implicit-flow tokens from the hash', () => {
    expect(parseAuthLink('shaadidesk://auth/callback#access_token=AT&expires_in=3600&refresh_token=RT&token_type=bearer&type=recovery')).toEqual({
      type: 'recovery',
      accessToken: 'AT',
      refreshToken: 'RT',
      code: '',
      error: '',
    });
  });
  it('reads a PKCE code from the query', () => expect(parseAuthLink('shaadidesk://auth/callback?code=abc')?.code).toBe('abc'));
  it('reads errors', () =>
    expect(parseAuthLink('shaadidesk://auth/callback#error=access_denied&error_description=Email+link+is+invalid+or+has+expired')?.error).toBe(
      'Email link is invalid or has expired',
    ));
  it('ignores links without tokens', () => {
    expect(parseAuthLink('shaadidesk://auth/callback')).toBeNull();
    expect(parseAuthLink(null)).toBeNull();
  });
});

describe('studios', () => {
  const rows = [
    { studio_id: 's1', name: 'Other', city: 'Delhi', region: 'north', role: 'crew', crew_id: 'c1' },
    { studio_id: 's2', name: 'Mine', city: 'Mohali', region: 'north', role: 'owner', crew_id: null },
    { studio_id: 's3', name: 'Bad', city: '', region: '', role: 'superuser', crew_id: null },
  ];
  const list: StudioRef[] = toStudioRefs(rows);
  it('maps rows and never trusts an unknown role (falls back to least access)', () => {
    expect(list[0]).toEqual({ id: 's1', name: 'Other', city: 'Delhi', region: 'north', role: 'crew', crewId: 'c1' });
    expect(list[2]!.role).toBe('crew');
  });
  it('prefers the saved studio, then an owned one, then the first', () => {
    expect(pickStudio(list, 's1')!.id).toBe('s1');
    expect(pickStudio(list, 'gone')!.id).toBe('s2');
    expect(pickStudio(list.slice(0, 1), null)!.id).toBe('s1');
    expect(pickStudio([], null)).toBeNull();
  });
  it('office = owner or manager', () => {
    expect([isOffice('owner'), isOffice('manager'), isOffice('crew'), isOffice('editor'), isOffice(null)]).toEqual([true, true, false, false, false]);
  });
});
