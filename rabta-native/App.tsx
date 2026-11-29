import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AuthScreen from './src/screens/AuthScreen';
import RiderDashboard from './src/screens/RiderDashboard';
import LaunchAnimation from './src/components/LaunchAnimation';
import {
  authorizeAccount,
  type AppRole,
  type AuthorizationResult,
} from './src/lib/authorization';
import { signOut } from './src/lib/auth';
import { supabase } from './src/lib/supabase';

const configuredRole = process.env.EXPO_PUBLIC_APP_ROLE;

const role: AppRole =
  configuredRole === 'vendor' || configuredRole === 'admin'
    ? configuredRole
    : 'rider';

const titles = {
  rider: 'RABTA RIDER',
  vendor: 'RABTA BUSINESS',
  admin: 'RABTA MANAGEMENT',
};

export default function App() {
  const [introDone, setIntroDone] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [access, setAccess] = useState<AuthorizationResult | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setUserId(data.session?.user.id ?? null);
      setChecking(false);
    });

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null);
      if (!session) setAccess(null);
    });

    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let active = true;

    async function checkAccess() {
      if (!userId) {
        setAccess(null);
        return;
      }

      setChecking(true);

      try {
        const result = await authorizeAccount(role);
        if (active) setAccess(result);
      } catch {
        if (active) {
          setAccess({
            allowed: false,
            message: 'Unable to verify your account. Please try again.',
          });
        }
      } finally {
        if (active) setChecking(false);
      }
    }

    void checkAccess();

    return () => {
      active = false;
    };
  }, [userId]);

  async function logout() {
    await signOut();
    setAccess(null);
    setUserId(null);
  }

  if (!introDone) {
    return <LaunchAnimation role={role} onFinish={() => setIntroDone(true)} />;
  }

  if (checking) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#173F35" />
        <Text style={styles.message}>Securing RABTA access...</Text>
      </View>
    );
  }

  if (!userId) {
    return (
      <AuthScreen
        role={role}
        onAuthenticated={() => setChecking(true)}
      />
    );
  }

  if (!access || !access.allowed) {
    return (
      <View style={styles.center}>
        <Text style={styles.title}>RABTA</Text>
        <Text style={styles.heading}>Access restricted</Text>
        <Text style={styles.message}>
          {access?.message ?? 'Unable to verify your account.'}
        </Text>
        <Pressable style={styles.button} onPress={() => void logout()}>
          <Text style={styles.buttonText}>Sign out</Text>
        </Pressable>
      </View>
    );
  }

  if (role === 'rider') {
    return <RiderDashboard canAcceptTasks={!!access.canAcceptTasks} />;
  }

  return (
    <View style={styles.center}>
      <Text style={styles.title}>RABTA</Text>
      <Text style={styles.heading}>{titles[role]}</Text>
      <Text style={styles.message}>{access.message}</Text>

      {role === 'admin' && (
        <Text style={styles.message}>
          Permissions loaded: {access.permissions?.length ?? 0}
        </Text>
      )}

      <Text style={styles.placeholder}>
        Native dashboard development is next.
      </Text>

      <Pressable style={styles.button} onPress={() => void logout()}>
        <Text style={styles.buttonText}>Sign out</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    backgroundColor: '#F7F7F5',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
  },
  title: {
    color: '#173F35',
    fontSize: 30,
    fontWeight: '800',
    letterSpacing: 3,
  },
  heading: {
    color: '#242824',
    fontSize: 19,
    fontWeight: '700',
    marginTop: 24,
    textAlign: 'center',
  },
  message: {
    color: '#626B65',
    fontSize: 14,
    textAlign: 'center',
    marginTop: 14,
  },
  notice: {
    color: '#8A5A00',
    backgroundColor: '#FFF1D6',
    padding: 14,
    borderRadius: 12,
    textAlign: 'center',
    marginTop: 20,
  },
  placeholder: {
    color: '#626B65',
    marginTop: 28,
    textAlign: 'center',
  },
  button: {
    backgroundColor: '#173F35',
    paddingVertical: 15,
    paddingHorizontal: 35,
    borderRadius: 12,
    marginTop: 30,
  },
  buttonText: {
    color: '#FFFFFF',
    fontWeight: '700',
  },
});