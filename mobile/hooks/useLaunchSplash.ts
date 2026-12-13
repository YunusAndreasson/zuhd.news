import * as SplashScreen from 'expo-splash-screen';
import { useEffect, useRef } from 'react';
import { markLaunch } from '../lib/launch-timing';

/** The themed shell has committed, including its loading or offline UI. */
export function useLaunchSplash(): void {
  const hidden = useRef(false);
  useEffect(() => {
    if (hidden.current) return;
    hidden.current = true;
    markLaunch('splash-hide-requested');
    SplashScreen.hide();
  }, []);
}
