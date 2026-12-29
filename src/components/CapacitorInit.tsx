'use client';

import { useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import {
  isNative,
  hideSplash,
  initNativePush,
  syncStatusBar,
  setupAndroidBackButton,
} from '@/lib/native';

/**
 * Mounts in the root layout and handles all Capacitor native setup.
 * No-ops entirely on web — safe to include unconditionally.
 */
export function CapacitorInit() {
  const { user } = useAuth();
  const { theme } = useTheme();

  // Hide splash and wire up Android back button once on mount
  useEffect(() => {
    if (!isNative()) return;
    hideSplash();
    const cleanup = setupAndroidBackButton();
    return cleanup;
  }, []);

  // Keep the status bar in sync when the user switches themes
  useEffect(() => {
    syncStatusBar(theme === 'dark');
  }, [theme]);

  // Register for push notifications once the user is signed in
  useEffect(() => {
    if (!user) return;
    initNativePush();
  }, [user]);

  return null;
}
