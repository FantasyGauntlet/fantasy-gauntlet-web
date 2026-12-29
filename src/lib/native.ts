'use client';

/**
 * Capacitor native-platform utilities.
 * All functions are safe to call on web — they no-op when not running in a
 * native Capacitor context, so no conditional checks are needed at call sites.
 */

import { Capacitor } from '@capacitor/core';
import { api } from './api';

export const isNative = (): boolean => Capacitor.isNativePlatform();
export const getPlatform = (): string => Capacitor.getPlatform(); // 'ios' | 'android' | 'web'

// ─── Push notifications ───────────────────────────────────────────────────────

let _pushInitialised = false;

export async function initNativePush(): Promise<void> {
  if (!isNative() || _pushInitialised) return;
  _pushInitialised = true;

  const { PushNotifications } = await import('@capacitor/push-notifications');

  const { receive } = await PushNotifications.requestPermissions();
  if (receive !== 'granted') return;

  await PushNotifications.register();

  await PushNotifications.addListener('registration', async ({ value: token }) => {
    try {
      await api.post('/users/me/device-tokens', { token });
    } catch (err) {
      console.warn('[native-push] token registration failed:', err);
    }
  });

  await PushNotifications.addListener('registrationError', (err) => {
    console.warn('[native-push] registration error:', err);
  });
}

// ─── Splash screen ────────────────────────────────────────────────────────────

export async function hideSplash(): Promise<void> {
  if (!isNative()) return;
  try {
    const { SplashScreen } = await import('@capacitor/splash-screen');
    await SplashScreen.hide({ fadeOutDuration: 300 });
  } catch {}
}

// ─── Status bar ───────────────────────────────────────────────────────────────

export async function syncStatusBar(isDark: boolean): Promise<void> {
  if (!isNative()) return;
  try {
    const { StatusBar, Style } = await import('@capacitor/status-bar');
    // LIGHT = light icons (for dark backgrounds); DARK = dark icons (for light backgrounds)
    await StatusBar.setStyle({ style: isDark ? Style.Light : Style.Dark });
    if (getPlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: isDark ? '#111118' : '#f5f5fa' });
    }
  } catch {}
}

// ─── Android back button ─────────────────────────────────────────────────────

/**
 * Intercepts the Android hardware back button.
 * Returns a cleanup function — call it on unmount.
 */
export function setupAndroidBackButton(): () => void {
  if (!isNative() || getPlatform() !== 'android') return () => {};

  let handle: { remove: () => void } | null = null;

  import('@capacitor/app').then(({ App }) => {
    App.addListener('backButton', ({ canGoBack }) => {
      if (canGoBack) {
        window.history.back();
      } else {
        App.exitApp();
      }
    }).then(h => { handle = h; });
  });

  return () => { handle?.remove(); };
}
