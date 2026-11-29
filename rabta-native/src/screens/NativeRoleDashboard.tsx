import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { supabase } from '../lib/supabase';
import type { AppRole } from '../lib/authorization';

type Props = { role: Exclude<AppRole, 'rider'>; permissions?: string[]; onSignOut: () => void };
type Row = Record<string, unknown>;

function display(value: unknown): string {
  if (value == null || value === '') return '—';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export default function NativeRoleDashboard({ role, permissions = [], onSignOut }: Props) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [profile, setProfile] = useState<Row | null>(null);
  const [records, setRecords] = useState<Row[]>([]);
  const [summary, setSummary] = useState<unknown>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      if (role === 'vendor') {
        const { data: auth, error: authError } = await supabase.auth.getUser();
        if (authError || !auth.user) throw authError ?? new Error('Please sign in again.');
        const [profileResult, orderResult] = await Promise.all([
          supabase.from('vendor_profiles').select('*').eq('user_id', auth.user.id).maybeSingle(),
          supabase.from('delivery_orders').select('id,order_number,status,created_at,customer_name,delivery_address')
            .eq('vendor_user_id', auth.user.id).order('created_at', { ascending: false }).limit(30),
        ]);
        if (profileResult.error) throw profileResult.error;
        if (orderResult.error) throw orderResult.error;
        setProfile((profileResult.data ?? null) as Row | null);
        setRecords((orderResult.data ?? []) as Row[]);
      } else {
        const [overview, operations] = await Promise.all([
          supabase.rpc('rabta_admin_overview'),
          supabase.rpc('rabta_admin_list_operations'),
        ]);
        if (overview.error) throw overview.error;
        if (operations.error) throw operations.error;
        setSummary(overview.data);
        setRecords(Array.isArray(operations.data) ? operations.data as Row[] : operations.data ? [operations.data as Row] : []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [role]);

  useEffect(() => { void load(); }, [load]);

  const title = role === 'vendor' ? 'Business overview' : 'Operations overview';
  const subtitle = role === 'vendor' ? 'RABTA VENDOR' : 'RABTA ADMIN';
  const orderCount = records.length;

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <View>
          <Text style={styles.brand}>RABTA</Text>
          <Text style={styles.eyebrow}>{subtitle}</Text>
        </View>
        <Pressable onPress={onSignOut} style={styles.signOut}><Text style={styles.signOutText}>Sign out</Text></Pressable>
      </View>
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load(); }} />}>
        <Text style={styles.heading}>{title}</Text>
        <Text style={styles.muted}>Live information from your RABTA account.</Text>
        {loading ? <ActivityIndicator size="large" color="#173F35" style={{ marginTop: 30 }} /> : null}
        {!!error && <View style={styles.error}><Text style={styles.errorText}>{error}</Text></View>}
        {role === 'vendor' ? (
          <>
            <View style={styles.card}>
              <Text style={styles.cardLabel}>BUSINESS PROFILE</Text>
              <Text style={styles.cardTitle}>{display(profile?.business_name ?? 'Business profile not completed')}</Text>
              <Text style={styles.muted}>Status: {display(profile?.account_status)}</Text>
              <Text style={styles.muted}>Category: {display(profile?.business_category)}</Text>
            </View>
            <View style={styles.metric}><Text style={styles.metricNumber}>{orderCount}</Text><Text style={styles.metricLabel}>Recent orders</Text></View>
            <Text style={styles.section}>Recent orders</Text>
            {records.map((item, index) => <View key={display(item.id ?? index)} style={styles.card}>
              <Text style={styles.cardTitle}>Order {display(item.order_number)}</Text>
              <Text style={styles.muted}>{display(item.customer_name)} · {display(item.status)}</Text>
              <Text style={styles.muted}>{display(item.delivery_address)}</Text>
            </View>)}
            {!records.length && !loading && <View style={styles.card}><Text style={styles.muted}>No orders are available yet.</Text></View>}
          </>
        ) : (
          <>
            <View style={styles.card}>
              <Text style={styles.cardLabel}>PLATFORM OVERVIEW</Text>
              <Text style={styles.body}>{summary == null ? 'Overview is not available.' : display(summary)}</Text>
            </View>
            <View style={styles.metric}><Text style={styles.metricNumber}>{orderCount}</Text><Text style={styles.metricLabel}>Operations returned</Text></View>
            <Text style={styles.section}>Recent operations</Text>
            {records.map((item, index) => <View key={display(item.id ?? item.order_id ?? index)} style={styles.card}>
              {Object.entries(item).slice(0, 7).map(([key, value]) => <Text key={key} style={styles.muted}>{key.replace(/_/g, ' ')}: {display(value)}</Text>)}
            </View>)}
            {!records.length && !loading && <View style={styles.card}><Text style={styles.muted}>No operation records were returned.</Text></View>}
            <View style={styles.card}>
              <Text style={styles.cardLabel}>YOUR PERMISSIONS</Text>
              <Text style={styles.body}>{permissions.length ? permissions.join(' · ') : 'No permissions were returned for this role.'}</Text>
            </View>
          </>
        )}
        <Pressable style={styles.refresh} onPress={() => { setRefreshing(true); void load(); }}><Text style={styles.refreshText}>Refresh data</Text></Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F5F7F5' },
  header: { backgroundColor: '#173F35', paddingTop: 54, paddingBottom: 22, paddingHorizontal: 22, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { color: '#FFFFFF', fontSize: 26, fontWeight: '900', letterSpacing: 3 },
  eyebrow: { color: '#C9E0D2', fontSize: 10, fontWeight: '800', letterSpacing: 2, marginTop: 4 },
  signOut: { borderWidth: 1, borderColor: '#A9C6B5', borderRadius: 10, paddingHorizontal: 13, paddingVertical: 9 },
  signOutText: { color: '#FFFFFF', fontWeight: '700', fontSize: 12 },
  content: { padding: 18, paddingBottom: 40 },
  heading: { color: '#1C2D24', fontSize: 23, fontWeight: '900', marginTop: 5 },
  muted: { color: '#65736A', fontSize: 13, lineHeight: 20, marginTop: 5 },
  card: { backgroundColor: '#FFFFFF', borderRadius: 15, borderWidth: 1, borderColor: '#E3EAE4', padding: 16, marginTop: 14 },
  cardLabel: { color: '#6B7C70', fontSize: 10, fontWeight: '900', letterSpacing: 1.3, marginBottom: 7 },
  cardTitle: { color: '#20352A', fontSize: 16, fontWeight: '800' },
  body: { color: '#304238', fontSize: 13, lineHeight: 20 },
  metric: { backgroundColor: '#E4F0E8', borderRadius: 15, padding: 18, marginTop: 14 },
  metricNumber: { color: '#173F35', fontSize: 30, fontWeight: '900' },
  metricLabel: { color: '#456454', fontWeight: '700', marginTop: 3 },
  section: { color: '#20352A', fontSize: 17, fontWeight: '800', marginTop: 22 },
  error: { backgroundColor: '#FCE8E6', borderRadius: 12, padding: 13, marginTop: 14 },
  errorText: { color: '#A42626', fontSize: 13 },
  refresh: { backgroundColor: '#173F35', borderRadius: 12, alignItems: 'center', padding: 15, marginTop: 22 },
  refreshText: { color: '#FFFFFF', fontWeight: '800' },
});
