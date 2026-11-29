import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import AuthScreen from './src/screens/AuthScreen';
import RiderDashboard from './src/screens/RiderDashboard';
import VendorDashboard from './src/screens/VendorDashboard';
import AdminDashboard from './src/screens/AdminDashboard';
import { authorizeAccount, type AppRole, type AuthorizationResult } from './src/lib/authorization';
import { signOut } from './src/lib/auth';
import { supabase } from './src/lib/supabase';

const configuredRole = process.env.EXPO_PUBLIC_APP_ROLE;
const role: AppRole = configuredRole === 'vendor' || configuredRole === 'admin' ? configuredRole : 'rider';

export default function App() {
  const [userId, setUserId] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [access, setAccess] = useState<AuthorizationResult | null>(null);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (mounted) {
        setUserId(data.session?.user.id ?? null);
        setChecking(false);
      }
    });
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
      if (!session) setAccess(null);
    });
    return () => {
      mounted = false;
      data.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let active = true;
    async function checkAccess() {
      if (!userId) {
        setAccess(null);
        setChecking(false);
        return;
      }
      setChecking(true);
      try {
        const result = await authorizeAccount(role);
        if (active) setAccess(result);
      } catch {
        if (active) setAccess({ allowed: false, message: 'Unable to verify your account. Please try again.' });
      } finally {
        if (active) setChecking(false);
      }
    }
    void checkAccess();
    return () => { active = false; };
  }, [userId]);

  async function logout() {
    await signOut();
    setAccess(null);
    setUserId(null);
  }

  if (checking) {
    return <View style={styles.center}><ActivityIndicator size="large" color="#173F35" /><Text style={styles.message}>Securing RABTA access...</Text></View>;
  }
  if (!userId) return <AuthScreen role={role} onAuthenticated={() => setChecking(true)} />;

  if (!access?.allowed) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>RABTA</Text>
        <Text style={styles.heading}>Access restricted</Text>
        <Text style={styles.message}>{access?.message ?? 'Unable to verify your account.'}</Text>
        <Pressable style={styles.button} onPress={() => void logout()}><Text style={styles.buttonText}>Sign out</Text></Pressable>
      </View>
    );
  }

  if (role === 'rider') return <RiderDashboard canAcceptTasks={!!access.canAcceptTasks} onSignOut={() => void logout()} />;
  if (role === 'vendor') return <VendorDashboard onSignOut={() => void logout()} />;
  return <AdminDashboard permissions={access.permissions ?? []} onSignOut={() => void logout()} />;
}

const styles = StyleSheet.create({
  center: { flex: 1, backgroundColor: '#F7F7F5', alignItems: 'center', justifyContent: 'center', padding: 28 },
  title: { color: '#173F35', fontSize: 30, fontWeight: '800', letterSpacing: 3 },
  heading: { color: '#242824', fontSize: 19, fontWeight: '700', marginTop: 24, textAlign: 'center' },
  message: { color: '#626B65', fontSize: 14, textAlign: 'center', marginTop: 14 },
  button: { backgroundColor: '#173F35', paddingVertical: 15, paddingHorizontal: 35, borderRadius: 12, marginTop: 30 },
  buttonText: { color: '#FFFFFF', fontWeight: '700' },
});
