import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { supabase } from './supabase';
import { platformFor } from './pushRouting';

export const RIDER_CHANNEL_ID = 'rider-deliveries';
let lastToken: string | null = null;

/** Shows the banner, plays the sound and adds to the notification list even while the app is open. */
export function configureNotificationHandler() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

/** Audible, vibrating, heads-up channel. Android caches channel settings, so the id is stable and settings are set once. */
export async function ensureAndroidChannel() {
  if (Platform.OS !== 'android') return;
  await Notifications.setNotificationChannelAsync(RIDER_CHANNEL_ID, {
    name: 'New delivery opportunities',
    importance: Notifications.AndroidImportance.MAX,
    sound: 'default',
    enableVibrate: true,
    vibrationPattern: [0, 400, 200, 400],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    showBadge: false,
  });
}

export type PushRegistration = { ok: boolean; reason?: 'permission' | 'failed'; message?: string };

/** Asks permission, obtains the Expo push token and registers it for the signed-in rider. Safe to call repeatedly. */
export async function registerRiderPush(): Promise<PushRegistration> {
  const platform = platformFor(Platform.OS);
  if (!platform) return { ok: false, reason: 'failed', message: 'Unsupported platform' };
  await ensureAndroidChannel();
  let status = (await Notifications.getPermissionsAsync()).status;
  if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
  if (status !== 'granted') return { ok: false, reason: 'permission', message: 'Notifications are turned off for RABTA.' };
  try {
    // The Expo project id is read from the app config (extra.eas.projectId); emulators without Google services reject here.
    const token = (await Notifications.getExpoPushTokenAsync()).data;
    const { error } = await supabase.rpc('rider_register_push_token', { p_token: token, p_platform: platform, p_label: null });
    if (error) return { ok: false, reason: 'failed', message: error.message };
    lastToken = token;
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: 'failed', message: e instanceof Error ? e.message : String(e) };
  }
}

/** Called on sign-out so a shared phone stops receiving the previous rider's alerts. */
export async function unregisterRiderPush(): Promise<void> {
  if (!lastToken) return;
  try { await supabase.rpc('rider_unregister_push_token', { p_token: lastToken }); } catch { /* best effort */ }
  lastToken = null;
}
