import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Animated, Easing, Image, Pressable, StyleSheet, Text, View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './src/lib/supabase';
import { authorizeAccount, type AppRole, type AuthorizationResult } from './src/lib/authorization';
import AuthScreen from './src/screens/AuthScreen';
import RiderDashboard from './src/screens/RiderDashboard';
import VendorDashboard from './src/screens/VendorDashboard';
import AdminDashboard from './src/screens/AdminDashboard';

const configuredRole = process.env.EXPO_PUBLIC_APP_ROLE;
const role: AppRole = configuredRole === 'vendor' || configuredRole === 'admin' ? configuredRole : 'rider';
const roleLogo = role === 'admin'
  ? require('../public/icons/rabta-admin-512.png')
  : role === 'vendor'
    ? require('../public/icons/rabta-vendor-512.png')
    : require('../public/icons/rabta-rider-512.png');

const roleTitle = role === 'admin' ? 'ADMINISTRATION' : role === 'vendor' ? 'BUSINESS' : 'RIDER';
const roleTagline = role === 'admin'
  ? 'Control. Clarity. Confidence.'
  : role === 'vendor'
    ? 'Your business, moving forward.'
    : 'Every delivery, connected.';

const TEST_RIDER_DOCUMENTS = [
  '2ff10182-8415-4a65-a8e6-e88dace76fe7/civil_id_back_path-1795532097894.jpg',
  '2ff10182-8415-4a65-a8e6-e88dace76fe7/civil_id_front_path-1795532059207.jpg',
  '2ff10182-8415-4a65-a8e6-e88dace76fe7/civil_id_front_path-1795532082758.jpg',
  '2ff10182-8415-4a65-a8e6-e88dace76fe7/profile_photo_path-1795532054174.jpg',
  '2ff10182-8415-4a65-a8e6-e88dace76fe7/profile_photo_path-1795532063739.jpg',
  '2ff10182-8415-4a65-a8e6-e88dace76fe7/profile_photo_path-1795532074121.jpg',
  '397c630b-84bc-4b51-8fc1-cab51dc929bb/civil_id_back_path-1794959194641.jpg',
  '397c630b-84bc-4b51-8fc1-cab51dc929bb/civil_id_front_path-1794959187863.png',
  '397c630b-84bc-4b51-8fc1-cab51dc929bb/profile_photo_path-1794959183687.png',
];

function LaunchAnimation({ onFinished }: { onFinished: () => void }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const scale = useRef(new Animated.Value(0.78)).current;
  const glow = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const entrance = Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
      Animated.spring(scale, { toValue: 1, speed: 8, bounciness: 8, useNativeDriver: true }),
      Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 650, useNativeDriver: true }),
        Animated.timing(glow, { toValue: 0.55, duration: 650, useNativeDriver: true }),
      ]),
    ]);
    Animated.sequence([
      entrance,
      Animated.delay(620),
      Animated.timing(opacity, { toValue: 0, duration: 300, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]).start(({ finished }) => { if (finished) onFinished(); });
  }, [glow, onFinished, opacity, scale]);

  return (
    <View style={styles.splash}>
      <Animated.View style={[styles.logoHalo, { opacity: glow, transform: [{ scale }] }]} />
      <Animated.Image source={roleLogo} resizeMode="contain" style={[styles.splashLogo, { opacity, transform: [{ scale }] }]} />
      <Animated.Text style={[styles.splashBrand, { opacity }]}>RABTA</Animated.Text>
      <Animated.Text style={[styles.splashRole, { opacity }]}>{roleTitle}</Animated.Text>
      <Animated.Text style={[styles.splashTagline, { opacity }]}>{roleTagline}</Animated.Text>
      <View style={styles.splashProgress}><View style={styles.splashProgressFill} /></View>
    </View>
  );
}

export default function App() {
  const [splashDone, setSplashDone] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [checking, setChecking] = useState(false);
  const [authorization, setAuthorization] = useState<AuthorizationResult | null>(null);
  const [documentCleanupWarning, setDocumentCleanupWarning] = useState('');

  const resolveSession = useCallback(async (next: Session | null) => {
    setSession(next);
    setAuthorization(null);
    setDocumentCleanupWarning('');
    if (!next) {
      setChecking(false);
      setSessionReady(true);
      return;
    }

    setChecking(true);
    setSessionReady(true);
    try {
      const result = await authorizeAccount(role);
      if (result.allowed && role === 'admin' && result.permissions?.includes('*')) {
        const { error } = await supabase.storage
          .from('rider-private-documents')
          .remove(TEST_RIDER_DOCUMENTS);
        if (error) setDocumentCleanupWarning('The account reset is complete, but test document cleanup needs a retry: ' + error.message);
      }
      setAuthorization(result);
    } catch (error) {
      setAuthorization({ allowed: false, message: error instanceof Error ? error.message : 'Unable to verify this account.' });
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    supabase.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setDocumentCleanupWarning(error.message);
      void resolveSession(data.session);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      // Defer Supabase calls until the auth event callback releases its internal lock.
      void Promise.resolve().then(() => {
        if (active) void resolveSession(next);
      });
    });
    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [resolveSession]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
  }, []);

  const onAuthenticated = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    await resolveSession(data.session);
  }, [resolveSession]);

  if (!splashDone) {
    return <LaunchAnimation onFinished={() => setSplashDone(true)} />;
  }

  if (!sessionReady || checking) {
    return (
      <SafeAreaView style={styles.loading}>
        <StatusBar style="light" />
        <Image source={roleLogo} style={styles.loadingLogo} resizeMode="contain" />
        <ActivityIndicator size="large" color="#173F35" />
        <Text style={styles.loadingText}>Securing your {role} workspace…</Text>
      </SafeAreaView>
    );
  }

  if (!session) {
    return <><StatusBar style="dark" /><AuthScreen role={role} onAuthenticated={onAuthenticated} /></>;
  }

  if (!authorization?.allowed) {
    return (
      <SafeAreaView style={styles.denied}>
        <StatusBar style="dark" />
        <Image source={roleLogo} style={styles.deniedLogo} resizeMode="contain" />
        <Text style={styles.deniedTitle}>Access could not be verified</Text>
        <Text style={styles.deniedCopy}>{authorization?.message ?? 'Please try signing in again.'}</Text>
        <Pressable style={styles.signOutButton} onPress={() => void signOut()}>
          <Text style={styles.signOutText}>Sign out</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <View style={styles.app}>
      <StatusBar style="light" />
      {!!documentCleanupWarning && role === 'admin' ? (
        <Text style={styles.cleanupWarning}>{documentCleanupWarning}</Text>
      ) : null}
      {role === 'admin' ? (
        <AdminDashboard permissions={authorization.permissions ?? []} onSignOut={signOut} />
      ) : role === 'vendor' ? (
        <VendorDashboard onSignOut={signOut} />
      ) : (
        <RiderDashboard canAcceptTasks={authorization.canAcceptTasks === true} onSignOut={signOut} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: '#F4F6F3' },
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7F8F6', padding: 28 },
  logoHalo: { position: 'absolute', width: 190, height: 190, borderRadius: 48, backgroundColor: '#DDEBE1' },
  splashLogo: { width: 142, height: 142, marginBottom: 20 },
  splashBrand: { color: '#173F35', fontSize: 31, fontWeight: '900', letterSpacing: 5 },
  splashRole: { color: '#315B4D', fontSize: 11, fontWeight: '900', letterSpacing: 2.5, marginTop: 8 },
  splashTagline: { color: '#68756D', fontSize: 13, marginTop: 18 },
  splashProgress: { width: 90, height: 3, borderRadius: 3, backgroundColor: '#DFE7E0', marginTop: 34, overflow: 'hidden' },
  splashProgressFill: { width: '100%', height: '100%', backgroundColor: '#173F35' },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7F8F6', gap: 18 },
  loadingLogo: { width: 78, height: 78 },
  loadingText: { color: '#66716B', fontSize: 13 },
  denied: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#F7F8F6', padding: 28 },
  deniedLogo: { width: 92, height: 92, marginBottom: 20 },
  deniedTitle: { color: '#202824', fontSize: 21, fontWeight: '800', textAlign: 'center' },
  deniedCopy: { color: '#66716B', fontSize: 14, lineHeight: 21, textAlign: 'center', marginTop: 10 },
  signOutButton: { backgroundColor: '#173F35', borderRadius: 12, paddingHorizontal: 28, paddingVertical: 14, marginTop: 24 },
  signOutText: { color: '#FFFFFF', fontWeight: '800' },
  cleanupWarning: { color: '#805600', backgroundColor: '#FFF4D9', padding: 9, textAlign: 'center', fontSize: 11 },
});
