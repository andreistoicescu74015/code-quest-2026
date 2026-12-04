// Going back from a screen: what the arrow in a header and the back button of Android do.

import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { BackHandler, Platform } from 'react-native';

import { useSession } from '@/lib/session';

/** The address of the first screen: the list of tasks for a logged-in account, the login screen otherwise. */
function useFirstScreen(): '/' | '/login' {
  return useSession().session ? '/' : '/login';
}

/**
 * Gives the function that goes back from a screen: to the screen it was opened from, or to the first
 * screen when there is none. There is none when the screen was opened by its address, when the page
 * was loaded again, and when the screens under it belonged to an account that has logged out.
 */
export function useGoBack(): () => void {
  const router = useRouter();
  const first = useFirstScreen();
  return () => {
    if (router.canGoBack()) router.back();
    else router.replace(first);
  };
}

/**
 * Makes the back button of Android do what the arrow does. The arrow calls this, so it holds on every
 * screen that has one. The two first screens have none, and there the button leaves the application.
 */
export function useHardwareBack(): void {
  const router = useRouter();
  const first = useFirstScreen();

  useEffect(() => {
    // Only Android has the button. In a browser the listener is refused with an error in the console.
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      // With a screen under this one, the stack answers the press itself and goes back to it.
      if (router.canGoBack()) return false;
      router.replace(first);
      return true;
    });
    return () => subscription.remove();
  }, [router, first]);
}
