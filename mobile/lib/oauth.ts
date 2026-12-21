import * as AppleAuthentication from 'expo-apple-authentication';
import * as Google from 'expo-auth-session/providers/google';
// Facebook login is disabled — the integration has been broken for a while.
// Kept commented for a one-line re-enable once the Facebook app is fixed.
// import * as Facebook from 'expo-auth-session/providers/facebook';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

WebBrowser.maybeCompleteAuthSession();

export type OAuthToken = {
  idToken?: string;
  accessToken?: string;
};

/**
 * Sign in with Apple.
 * Uses the native iOS dialog on iOS. Android users should fall back to Google/email —
 * Apple sign-in on Android needs a web flow that's not wired up here.
 */
export async function signInWithApple(): Promise<OAuthToken | null> {
  if (Platform.OS !== 'ios') {
    throw new Error('Sign in with Apple is only available on iOS.');
  }

  try {
    const credential = await AppleAuthentication.signInAsync({
      requestedScopes: [
        AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
        AppleAuthentication.AppleAuthenticationScope.EMAIL,
      ],
    });

    if (!credential.identityToken) {
      throw new Error('Apple did not return an identity token.');
    }

    return { idToken: credential.identityToken };
  } catch (error: unknown) {
    // User cancelled
    if (
      error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code: string }).code === 'ERR_REQUEST_CANCELED'
    ) {
      return null;
    }
    throw error;
  }
}

const googleClientIds = {
  iosClientId: process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID_IOS,
  androidClientId: process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID_ANDROID,
  webClientId: process.env.EXPO_PUBLIC_GOOGLE_CLIENT_ID_WEB,
};

/** Whether this bundle carries the Google client ID its platform needs. */
const isGoogleConfigured = !!Platform.select({
  ios: googleClientIds.iosClientId,
  android: googleClientIds.androidClientId,
  default: googleClientIds.webClientId,
});

function useConfiguredGoogleAuth() {
  return Google.useAuthRequest({
    ...googleClientIds,
    scopes: ['openid', 'profile', 'email'],
  });
}

/** The same shape with a request that never loads, so the button stays off. */
function useUnavailableGoogleAuth(): ReturnType<
  typeof useConfiguredGoogleAuth
> {
  return [
    null,
    null,
    async () => {
      throw new Error('Google sign-in is not configured in this build.');
    },
  ];
}

if (!isGoogleConfigured) {
  console.warn('[oauth] No Google client ID in this bundle, sign-in is off.');
}

/**
 * Google sign-in hook - delegates to expo-auth-session's Google provider,
 * which picks the correct flow per platform (code + PKCE with reversed-DNS
 * redirect on iOS, token exchange on Android/web). Must be called at the top
 * of a component; use the returned `promptAsync` from event handlers.
 *
 * The provider throws while rendering when its client ID is missing. Both auth
 * screens call this hook, so an update published without the IDs closed the app
 * for everyone signed out, on every launch (9 Dec 2026). Without an ID, Google
 * sign-in is switched off and every other way in keeps working. The choice is
 * fixed for the life of the bundle, so the order of hooks never changes.
 */
export const useGoogleAuth = isGoogleConfigured
  ? useConfiguredGoogleAuth
  : useUnavailableGoogleAuth;

/**
 * Facebook sign-in hook — disabled (broken integration). Re-enable this
 * function and the import above once the Facebook OAuth app is working again.
 * Facebook returns an access token (not an id_token). The server no longer
 * accepts one: /api/auth/mobile/oauth dropped its Facebook branch because it
 * trusted tokens issued to any Facebook app. Re-enabling needs that branch
 * back with an app-id check (Graph API debug_token) first.
 */
// export function useFacebookAuth() {
//   return Facebook.useAuthRequest({
//     clientId: process.env.EXPO_PUBLIC_FACEBOOK_APP_ID,
//     scopes: ['public_profile', 'email'],
//   });
// }
