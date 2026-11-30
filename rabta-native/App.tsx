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
import { PreferencesProvider } from './src/lib/preferences';

const configuredRole = process.env.EXPO_PUBLIC_APP_ROLE;
const role: AppRole = configuredRole === 'vendor' || configuredRole === 'admin' ? configuredRole : 'rider';
const roleLogo = role === 'admin'
  ? require('./assets/rabta-admin-512.png')
  : role === 'vendor'
    ? require('./assets/rabta-vendor-512.png')
    : require('./assets/rabta-rider-512.png');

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
  const introOpacity = useRef(new Animated.Value(0)).current;
  const introY = useRef(new Animated.Value(22)).current;
  const logoOpacity = useRef(new Animated.Value(0)).current;
  const logoScale = useRef(new Animated.Value(0.72)).current;
  const ringScale = useRef(new Animated.Value(0.45)).current;
  const ringOpacity = useRef(new Animated.Value(0)).current;
  const sweep = useRef(new Animated.Value(-1)).current;
  const glow = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.sequence([
      Animated.parallel([
        Animated.timing(ringOpacity, { toValue: 0.72, duration: 500, useNativeDriver: true }),
        Animated.spring(ringScale, { toValue: 1.18, speed: 5, bounciness: 4, useNativeDriver: true }),
        Animated.timing(sweep, { toValue: 1, duration: 1050, easing: Easing.inOut(Easing.cubic), useNativeDriver: true }),
        Animated.sequence([
          Animated.timing(introOpacity, { toValue: 1, duration: 450, useNativeDriver: true }),
          Animated.delay(350),
          Animated.timing(introOpacity, { toValue: 0, duration: 300, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.delay(650),
          Animated.timing(introY, { toValue: -12, duration: 350, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        ]),
      ]),
      Animated.parallel([
        Animated.spring(logoScale, { toValue: 1, speed: 7, bounciness: 5, useNativeDriver: true }),
        Animated.timing(logoOpacity, { toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.timing(glow, { toValue: 1, duration: 700, useNativeDriver: true }),
      ]),
      Animated.delay(1050),
      Animated.timing(logoOpacity, { toValue: 0, duration: 260, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    ]);
    animation.start(({ finished }) => { if (finished) onFinished(); });
    return () => animation.stop();
  }, [glow, introOpacity, introY, logoOpacity, logoScale, onFinished, ringOpacity, ringScale, sweep]);

  return (
    <View style={styles.splash}>
      <StatusBar hidden />
      <View pointerEvents="none" style={styles.splashOrbitOuter} />
      <Animated.View pointerEvents="none" style={[styles.splashOrbit, { opacity: ringOpacity, transform: [{ scale: ringScale }] }]} />
      <Animated.View pointerEvents="none" style={[styles.splashSweep, { transform: [{ translateX: sweep.interpolate({ inputRange: [-1, 1], outputRange: [-260, 260] }) }, { rotate: '-24deg' }] }]} />
      <Animated.View style={[styles.splashIntro, { opacity: introOpacity, transform: [{ translateY: introY }] }]}>
        <Text style={styles.splashEyebrow}>A BETTER WAY TO MOVE</Text>
        <Text style={styles.splashWordmark}>RABTA</Text>
        <View style={styles.splashAccentLine} />
        <Text style={styles.splashPromise}>CONNECTED BY PURPOSE.</Text>
      </Animated.View>
      <Animated.View style={[styles.splashFinal, { opacity: logoOpacity, transform: [{ scale: logoScale }] }]}>
        <Animated.View style={[styles.splashLogoGlow, { opacity: glow }]} />
        <Image source={roleLogo} resizeMode="contain" style={styles.splashLogo} />
      </Animated.View>
      <View style={styles.splashFooter}>
        <View style={styles.splashFooterDot} />
        <Text style={styles.splashFooterText}>YOUR BUSINESS. YOUR RIDER. CONNECTED.</Text>
        <View style={styles.splashFooterDot} />
      </View>
    </View>
  );
}

function AppContent() {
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

export default function App() {
  return <PreferencesProvider><AppContent /></PreferencesProvider>;
}

const styles = StyleSheet.create({
  app: { flex: 1, backgroundColor: '#F4F6F3' },
  splash: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#071F1A', overflow: 'hidden' },
  splashOrbitOuter: { position: 'absolute', width: 310, height: 310, borderRadius: 155, borderWidth: 1, borderColor: 'rgba(104,190,151,0.12)' },
  splashOrbit: { position: 'absolute', width: 245, height: 245, borderRadius: 123, borderWidth: 1, borderColor: 'rgba(125,220,177,0.42)' },
  splashSweep: { position: 'absolute', width: 110, height: 520, backgroundColor: 'rgba(87,205,158,0.12)' },
  splashIntro: { alignItems: 'center', justifyContent: 'center' },
  splashEyebrow: { color: '#9CCDB5', fontSize: 10, fontWeight: '800', letterSpacing: 4, marginBottom: 17 },
  splashWordmark: { color: '#F4F8F4', fontSize: 54, fontWeight: '900', letterSpacing: 9, marginLeft: 9 },
  splashAccentLine: { width: 54, height: 3, borderRadius: 3, backgroundColor: '#D9A441', marginTop: 19, marginBottom: 17 },
  splashPromise: { color: '#C4D8CC', fontSize: 10, fontWeight: '700', letterSpacing: 3 },
  splashFinal: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  splashLogoGlow: { position: 'absolute', width: 255, height: 255, borderRadius: 70, backgroundColor: '#0E4A3A' },
  splashLogo: { width: 242, height: 242 },
  splashFooter: { position: 'absolute', bottom: 62, flexDirection: 'row', alignItems: 'center', gap: 10 },
  splashFooterDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#D9A441' },
  splashFooterText: { color: '#9AB9A8', fontSize: 8, fontWeight: '700', letterSpacing: 1.8 },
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
