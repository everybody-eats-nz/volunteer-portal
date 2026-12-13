import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

let os: 'ios' | 'android' = 'ios';

vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return os;
    },
    select: (options: Record<string, unknown>) =>
      os in options ? options[os] : options.default,
  },
}));
vi.mock('expo-apple-authentication', () => ({}));
vi.mock('expo-web-browser', () => ({ maybeCompleteAuthSession: vi.fn() }));

// Behaves like the real provider, which throws while rendering when the
// platform's client ID is undefined.
const loaded = [{ url: 'https://accounts.google.com' }, null, vi.fn()];
const useAuthRequest = vi.fn((config: Record<string, unknown>) => {
  const name = os === 'ios' ? 'iosClientId' : 'androidClientId';
  if (config[name] === undefined) {
    throw new Error(`Client Id property \`${name}\` must be defined`);
  }
  return loaded;
});
vi.mock('expo-auth-session/providers/google', () => ({ useAuthRequest }));

const load = async () => (await import('./oauth')).useGoogleAuth;

describe('useGoogleAuth', () => {
  beforeEach(() => {
    vi.resetModules();
    useAuthRequest.mockClear();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubEnv('EXPO_PUBLIC_GOOGLE_CLIENT_ID_IOS', undefined);
    vi.stubEnv('EXPO_PUBLIC_GOOGLE_CLIENT_ID_ANDROID', undefined);
    vi.stubEnv('EXPO_PUBLIC_GOOGLE_CLIENT_ID_WEB', undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    os = 'ios';
  });

  // The update of 9 Dec 2026 had no client IDs, and the login screen took the
  // app down with it on every launch.
  it.each(['ios', 'android'] as const)(
    'turns Google off instead of throwing when the %s client ID is missing',
    async (platform) => {
      os = platform;
      const [request, response, prompt] = (await load())();

      expect(request).toBeNull();
      expect(response).toBeNull();
      await expect(prompt()).rejects.toThrow('not configured');
      expect(useAuthRequest).not.toHaveBeenCalled();
    }
  );

  it('turns Google off when only the other platform has a client ID', async () => {
    os = 'android';
    vi.stubEnv('EXPO_PUBLIC_GOOGLE_CLIENT_ID_IOS', 'ios-id');

    expect((await load())()[0]).toBeNull();
  });

  it('uses the Google provider when the client ID is there', async () => {
    vi.stubEnv('EXPO_PUBLIC_GOOGLE_CLIENT_ID_IOS', 'ios-id');

    expect((await load())()).toBe(loaded);
    expect(useAuthRequest).toHaveBeenCalledWith(
      expect.objectContaining({ iosClientId: 'ios-id' })
    );
  });
});
