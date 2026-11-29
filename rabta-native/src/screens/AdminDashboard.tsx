import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { supabase } from '../lib/supabase';

type Metric = { metric_key: string; metric_value: number | string };
type Row = Record<string, unknown>;
type Section = 'overview' | 'operations' | 'people' | 'reset';
type ResetPreview = {
  vendors?: number;
  riders?: number;
  orders?: number;
  tasks?: number;
  delivery_batches?: number;
  rider_task_orders?: number;
  rider_task_events?: number;
  delivered_orders?: number;
  earnings?: number;
  vendor_wallet_transactions?: number;
  vendor_payments?: number;
  vendor_wallets?: number;
  notifications?: number;
  rider_payouts?: number;
  rider_payout_destinations?: number;
  admin_accounts_preserved?: number;
};
type ResetResult = {
  vendors_removed?: number;
  riders_removed?: number;
  orders_removed_including_delivered?: number;
  tasks_removed?: number;
  financial_and_related_records_removed?: Record<string, number>;
  auth_users_deleted?: number;
  admin_accounts_preserved?: boolean;
  audit_recorded?: boolean;
};
const labels: Record<string, string> = {
  orders_pending: 'Pending orders',
  orders_active: 'Active deliveries',
  orders_delivered: 'Delivered orders',
  riders_pending: 'Riders awaiting review',
  vendors_pending: 'Vendors awaiting review',
  support_open: 'Open support cases',
};
const RESET_PHRASE = 'RESET VENDOR AND RIDER TEST DATA';

export default function AdminDashboard({ permissions, onSignOut }: { permissions: string[]; onSignOut: () => void }) {
  const [metrics, setMetrics] = useState<Metric[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [section, setSection] = useState<Section>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [resetPreview, setResetPreview] = useState<ResetPreview | null>(null);
  const [resetResult, setResetResult] = useState<ResetResult | null>(null);
  const [confirmation, setConfirmation] = useState('');
  const [resetBusy, setResetBusy] = useState(false);
  const isOwner = permissions.includes('*');
  const can = (permission: string) => isOwner || permissions.includes(permission);

  const load = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      if (section === 'overview') {
        const { data, error: e } = await supabase.rpc('rabta_admin_overview');
        if (e) throw e;
        setMetrics((data ?? []) as Metric[]);
        setRows([]);
      } else if (section === 'operations') {
        if (!can('orders.view') && !can('tasks.manage')) throw new Error('Your role does not have operations access.');
        const { data, error: e } = await supabase.rpc('rabta_admin_list_operations', { p_status: null, p_limit: 100 });
        if (e) throw e;
        setRows((data ?? []) as Row[]);
      } else if (section === 'people') {
        if (!can('riders.view') && !can('vendors.view')) throw new Error('Your role does not have directory access.');
        const { data, error: e } = await supabase.rpc('rabta_admin_list_people', { p_search: null, p_kind: null });
        if (e) throw e;
        setRows((data ?? []) as Row[]);
      } else {
        if (!isOwner) throw new Error('Only the RABTA owner can access the test-data reset.');
        const { data, error: e } = await supabase.rpc('rabta_admin_test_reset_preview');
        if (e) throw e;
        setResetPreview((data ?? {}) as ResetPreview);
        setResetResult(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [section, permissions, isOwner]);

  useEffect(() => { void load(); }, [load]);

  const tabs: [Section, string][] = [['overview', 'Overview'], ['operations', 'Operations'], ['people', 'People']];
  if (isOwner) tabs.push(['reset', 'Test reset']);

  async function executeReset() {
    if (!isOwner || confirmation.trim() !== RESET_PHRASE) return;
    setResetBusy(true);
    setError('');
    try {
      const { data, error: e } = await supabase.rpc('rabta_admin_reset_test_accounts', { p_confirmation: RESET_PHRASE });
      if (e) throw e;
      setResetResult((data ?? {}) as ResetResult);
      setConfirmation('');
      setResetPreview(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setResetBusy(false);
    }
  }

  function confirmReset() {
    Alert.alert(
      'Final confirmation required',
      'This permanently removes all vendor and rider profiles and their linked test orders, including delivered orders, delivery tasks, and associated vendor/rider financial records. Admin accounts, roles, permissions, platform settings, and audit history are protected. Continue only if this is the intended test reset.',
      [{ text: 'Cancel', style: 'cancel' }, { text: 'Continue with reset', style: 'destructive', onPress: () => { void executeReset(); } }],
    );
  }

  return (
    <View style={st.root}>
      <View style={st.header}>
        <View><Text style={st.brand}>RABTA</Text><Text style={st.sub}>ADMINISTRATION</Text></View>
        <Pressable onPress={onSignOut} style={st.out}><Text style={st.outText}>Sign out</Text></Pressable>
      </View>
      <View style={st.tabs}>
        {tabs.map(([id, label]) => <Pressable key={id} onPress={() => setSection(id)} style={[st.tab, section === id && st.activeTab]}><Text style={[st.tabText, section === id && st.activeText]}>{label}</Text></Pressable>)}
      </View>
      <ScrollView contentContainerStyle={st.content} refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load()} />}>
        <Text style={st.title}>{section === 'overview' ? 'Platform overview' : section === 'operations' ? 'Delivery operations' : section === 'people' ? 'Riders and vendors' : 'Reset test environment'}</Text>
        <Text style={st.copy}>{section === 'reset' ? 'Owner-only maintenance. Review the exact record counts before confirming any deletion.' : 'Access is restricted by your assigned administrator permissions.'}</Text>
        {loading ? <ActivityIndicator color="#173F35" style={{ marginTop: 25 }} /> : error ? <Text style={st.error}>{error}</Text> : null}
        {!loading && !error && section === 'overview' && <View style={st.grid}>{metrics.map(m => <View key={m.metric_key} style={st.metric}><Text style={st.metricValue}>{Number(m.metric_value).toLocaleString()}</Text><Text style={st.metricLabel}>{labels[m.metric_key] ?? m.metric_key.replaceAll('_', ' ')}</Text></View>)}</View>}
        {!loading && !error && section === 'operations' && (rows.length === 0 ? <Text style={st.empty}>No records returned.</Text> : rows.map((r, i) => <View key={String(r.order_id ?? r.id ?? r.user_id ?? i)} style={st.card}><Text style={st.rowTitle}>{String(r.order_number ?? r.full_name ?? r.business_name ?? r.name ?? 'RABTA record')}</Text><Text style={st.copy}>Status: {String(r.status ?? '—')} · Vendor: {String(r.vendor_name ?? '—')}</Text><Text style={st.copy}>Rider: {String(r.rider_name ?? 'Unassigned')}{r.rider_status ? ` · Task: ${String(r.rider_status)}` : ''}</Text><Text style={st.copy}>Customer: {String(r.customer_name ?? '—')} · Scheduled: {String(r.scheduled_date ?? '—')}</Text></View>))}
        {!loading && !error && section === 'people' && (rows.length === 0 ? <Text style={st.empty}>No records returned.</Text> : rows.map((r, i) => <View key={String(r.id ?? r.user_id ?? i)} style={st.card}><Text style={st.rowTitle}>{String(r.full_name ?? r.business_name ?? r.name ?? 'RABTA account')}</Text><Text style={st.copy}>{Object.entries(r).filter(([k, v]) => !['id', 'user_id', 'order_number', 'full_name', 'business_name', 'name'].includes(k) && v !== null && typeof v !== 'object').slice(0, 5).map(([k, v]) => k.replaceAll('_', ' ') + ': ' + String(v)).join(' · ')}</Text></View>))}
        {!loading && !error && section === 'reset' && resetResult && <View style={st.successCard}><Text style={st.rowTitle}>Reset completed</Text><Text style={st.copy}>Vendor profiles removed: {resetResult.vendors_removed ?? 0}</Text><Text style={st.copy}>Rider profiles removed: {resetResult.riders_removed ?? 0}</Text><Text style={st.copy}>Orders removed, including delivered: {resetResult.orders_removed_including_delivered ?? 0}</Text><Text style={st.copy}>Delivery tasks removed: {resetResult.tasks_removed ?? 0}</Text><Text style={st.copy}>Financial and linked records: {JSON.stringify(resetResult.financial_and_related_records_removed ?? {})}</Text><Text style={st.copy}>Admin accounts preserved: {resetResult.admin_accounts_preserved ? 'Yes' : 'Not confirmed'}</Text><Text style={st.copy}>Audit entry recorded: {resetResult.audit_recorded ? 'Yes' : 'Not confirmed'}</Text></View>}
        {!loading && !error && section === 'reset' && resetPreview && !resetResult && <View style={st.card}>
          <Text style={st.rowTitle}>Records scheduled for removal</Text>
          <View style={st.previewRow}><Text style={st.previewLabel}>Vendor profiles</Text><Text style={st.previewValue}>{resetPreview.vendors ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Rider profiles</Text><Text style={st.previewValue}>{resetPreview.riders ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Orders (all statuses)</Text><Text style={st.previewValue}>{resetPreview.orders ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Delivered orders included</Text><Text style={st.previewValue}>{resetPreview.delivered_orders ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Rider tasks</Text><Text style={st.previewValue}>{resetPreview.tasks ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Delivery batches</Text><Text style={st.previewValue}>{resetPreview.delivery_batches ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Rider task-order links</Text><Text style={st.previewValue}>{resetPreview.rider_task_orders ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Rider task events</Text><Text style={st.previewValue}>{resetPreview.rider_task_events ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Rider earnings records</Text><Text style={st.previewValue}>{resetPreview.earnings ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Vendor wallet transactions</Text><Text style={st.previewValue}>{resetPreview.vendor_wallet_transactions ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Vendor payment records</Text><Text style={st.previewValue}>{resetPreview.vendor_payments ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Vendor wallets</Text><Text style={st.previewValue}>{resetPreview.vendor_wallets ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Rider payouts</Text><Text style={st.previewValue}>{resetPreview.rider_payouts ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Rider payout destinations</Text><Text style={st.previewValue}>{resetPreview.rider_payout_destinations ?? 0}</Text></View>
          <View style={st.previewRow}><Text style={st.previewLabel}>Related notifications</Text><Text style={st.previewValue}>{resetPreview.notifications ?? 0}</Text></View>
          <Text style={st.warning}>Admin accounts and roles are preserved. Auth identities are not deleted by this reset; use new email addresses for fresh vendor and rider registrations.</Text>
          <Pressable onPress={() => void load()} style={st.secondaryButton}><Text style={st.secondaryText}>Refresh preview</Text></Pressable>
          <Text style={st.confirmLabel}>Type this exact phrase to enable reset:</Text>
          <Text style={st.phrase}>{RESET_PHRASE}</Text>
          <TextInput value={confirmation} onChangeText={setConfirmation} autoCapitalize="characters" autoCorrect={false} placeholder="Enter confirmation phrase" placeholderTextColor="#8B948E" style={st.input} />
          <Pressable disabled={resetBusy || confirmation.trim() !== RESET_PHRASE} onPress={confirmReset} style={[st.dangerButton, (resetBusy || confirmation.trim() !== RESET_PHRASE) && st.disabled]}><Text style={st.dangerText}>{resetBusy ? 'Resetting…' : 'Permanently reset test data'}</Text></Pressable>
        </View>}
      </ScrollView>
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#F4F6F3' },
  header: { backgroundColor: '#173F35', paddingHorizontal: 22, paddingTop: 48, paddingBottom: 20, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  brand: { fontSize: 25, fontWeight: '900', letterSpacing: 3, color: '#fff' },
  sub: { fontSize: 10, fontWeight: '800', letterSpacing: 2, color: '#D5E8DD', marginTop: 3 },
  out: { borderWidth: 1, borderColor: '#78978C', borderRadius: 10, paddingHorizontal: 13, paddingVertical: 9 },
  outText: { color: '#fff', fontWeight: '700' },
  tabs: { flexDirection: 'row', backgroundColor: '#fff', paddingHorizontal: 10, borderBottomWidth: 1, borderColor: '#E1E7E1' },
  tab: { paddingVertical: 14, paddingHorizontal: 13, borderBottomWidth: 3, borderBottomColor: 'transparent' },
  activeTab: { borderBottomColor: '#173F35' },
  tabText: { fontSize: 12, color: '#66716B', fontWeight: '700' },
  activeText: { color: '#173F35' },
  content: { padding: 18, paddingBottom: 40 },
  title: { fontSize: 24, fontWeight: '900', color: '#202824' },
  copy: { fontSize: 12, color: '#66716B', marginTop: 5, lineHeight: 18 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 20 },
  metric: { width: '47%', flexGrow: 1, backgroundColor: '#fff', borderRadius: 14, padding: 16, borderWidth: 1, borderColor: '#E1E7E1' },
  metricValue: { fontSize: 26, fontWeight: '900', color: '#173F35' },
  metricLabel: { fontSize: 12, color: '#66716B', marginTop: 5, textTransform: 'capitalize' },
  card: { backgroundColor: '#fff', borderRadius: 13, padding: 15, marginTop: 12, borderWidth: 1, borderColor: '#E1E7E1' },
  successCard: { backgroundColor: '#EAF4EC', borderRadius: 13, padding: 16, marginTop: 16, borderWidth: 1, borderColor: '#B7D7C0' },
  rowTitle: { fontSize: 15, fontWeight: '800', color: '#202824' },
  empty: { marginTop: 20, color: '#66716B' },
  error: { marginTop: 20, color: '#B42318' },
  previewRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: '#EEF1ED' },
  previewLabel: { fontSize: 13, color: '#56615A', flex: 1 },
  previewValue: { fontSize: 15, color: '#173F35', fontWeight: '900' },
  warning: { fontSize: 12, lineHeight: 18, color: '#8A4B10', backgroundColor: '#FFF4E5', padding: 12, borderRadius: 10, marginTop: 14 },
  secondaryButton: { alignItems: 'center', borderWidth: 1, borderColor: '#173F35', borderRadius: 10, padding: 12, marginTop: 14 },
  secondaryText: { color: '#173F35', fontWeight: '800' },
  confirmLabel: { fontSize: 12, color: '#56615A', fontWeight: '700', marginTop: 18 },
  phrase: { fontSize: 12, color: '#202824', fontWeight: '900', marginTop: 5 },
  input: { backgroundColor: '#F8FAF8', borderWidth: 1, borderColor: '#CBD5CE', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 12, color: '#202824', marginTop: 9 },
  dangerButton: { backgroundColor: '#A62929', borderRadius: 10, alignItems: 'center', padding: 14, marginTop: 12 },
  dangerText: { color: '#fff', fontWeight: '900' },
  disabled: { opacity: 0.45 },
});
