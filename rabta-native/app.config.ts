import type { ExpoConfig } from 'expo/config';

const role = process.env.EXPO_PUBLIC_APP_ROLE || 'rider';

const apps = {
  rider: {
    name: 'RABTA Rider',
    slug: 'rabta-rider',
    package: 'com.rabta.rider',
    icon: './assets/rabta-rider-512.png',
  },
  vendor: {
    name: 'RABTA Vendor',
    slug: 'rabta-vendor',
    package: 'com.rabta.vendor',
    icon: './assets/rabta-vendor-512.png',
  },
  admin: {
    name: 'RABTA Super Admin',
    slug: 'rabta-admin',
    package: 'com.rabta.admin',
    icon: './assets/rabta-admin-512.png',
  },
} as const;

if (!(role in apps)) throw new Error(`Invalid EXPO_PUBLIC_APP_ROLE: ${role}`);
const app = apps[role as keyof typeof apps];

const config: ExpoConfig = {
  name: app.name,
  slug: app.slug,
  version: '1.0.1',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  icon: app.icon,
  ios: {
    bundleIdentifier: app.package,
    supportsTablet: true,
    buildNumber: '1',
  },
  android: {
    package: app.package,
    versionCode: 3,
    adaptiveIcon: {
      foregroundImage: app.icon,
      backgroundColor: '#173F35',
    },
    permissions: ['ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION', 'VIBRATE', 'POST_NOTIFICATIONS'],
  },
  plugins: [
    'expo-notifications',
    ['expo-location', { locationWhenInUsePermission: 'RABTA uses your location during active deliveries to verify vendor pickups and customer drop-offs.' }],
    ['expo-image-picker', {
      photosPermission: 'RABTA uses your photos to upload rider identity documents and profile photos.',
      cameraPermission: 'RABTA uses your camera to capture rider identity documents and profile photos.',
      microphonePermission: false,
    }],
    ['expo-splash-screen', {
      backgroundColor: '#071F1A',
    }],
  ],
  extra: {
    portalOrigin: process.env.EXPO_PUBLIC_RABTA_PORTAL_URL || 'https://rabta-test-v2.derawill27.workers.dev',
    eas: {
      projectId: 'ebb9d917-6a2e-4d06-9181-46d025abe0a5',
    },
  },
};

export default config;
