import type { ExpoConfig } from 'expo/config';

const role = process.env.EXPO_PUBLIC_APP_ROLE || 'rider';

const apps = {
  rider: {
    name: 'RABTA Rider',
    slug: 'rabta-rider',
    package: 'com.rabta.rider',
    icon: '../public/icons/rabta-rider-512.png',
  },
  vendor: {
    name: 'RABTA Vendor',
    slug: 'rabta-vendor',
    package: 'com.rabta.vendor',
    icon: '../public/icons/rabta-vendor-512.png',
  },
  admin: {
    name: 'RABTA Admin',
    slug: 'rabta-admin',
    package: 'com.rabta.admin',
    icon: '../public/icons/rabta-admin-512.png',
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
    ['expo-splash-screen', {
      image: app.icon,
      imageWidth: 180,
      resizeMode: 'contain',
      backgroundColor: '#F7F8F6',
    }],
  ],
  extra: {
    portalOrigin: process.env.EXPO_PUBLIC_RABTA_PORTAL_URL || 'https://rabta-test-v2.derawill27.workers.dev',
  },
};

export default config;
