import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.fantasygauntlet.app',
  appName: 'Fantasy Gauntlet',
  webDir: 'public',
  server: {
    url: 'https://www.fantasygauntlet.com',
    cleartext: false,
  },
  ios: {
    contentInset: 'automatic',
  },
  android: {
    captureInput: true,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 2000,
      backgroundColor: '#111118',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      style: 'LIGHT',         // light icons on the app's dark background
      backgroundColor: '#111118',
      overlaysWebView: false,
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
