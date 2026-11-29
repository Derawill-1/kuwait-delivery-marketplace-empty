import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { supabase } from '../lib/supabase';

type Props = {
  canAcceptTasks: boolean;
};

type Stop = {
  order_id: string;
  order_number: string;
  customer_name: string;
  delivery_address: string;
  delivery_lat: number | null;
  delivery_lng: number | null;
  distance_km: number | null;
  eta_minutes: number | null;
  service_fee: number | null;
};

type AvailableTask = {
  task_type: 'single' | 'batch';
  task_key: string;
  order_id?: string;
  order_number?: string;
  batch_number?: string | null;
  pickup_address: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  customer_name?: string;
  delivery_address?: string;
  distance_km?: number | null;
  eta_minutes?: number | null;
  service_fee?: number | null;
  schedule_type: string;
  scheduled_date: string | null;
  window_start: string | null;
  window_end: string | null;
  created_at: string;
  orders?: Stop[];
  routeOrder?: Stop[];
  roadKm?: number | null;
  roadMinutes?: number | null;
};

type ActiveTask = {
  id: string;
  task_type: string;
  status: string;
  accepted_at: string;
  batch_id: string | null;
};

type TaskStop = {
  id: string;
  order_id: string;
  stop_sequence: number;
  stop_status: string;
  order?: {
    order_number: string;
    customer_name: string;
    delivery_address: string;
  };
};

type HistoryTask = {
  id: string;
  task_type: string;
  status: string;
  accepted_at: string;
  delivered_at: string | null;
};

type Tab = 'available' | 'active' | 'history';

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

function Button({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={[styles.button, disabled && styles.disabled]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </Pressable>
  );
}

export default function RiderDashboard({ canAcceptTasks }: Props) {
  const [tab, setTab] = useState<Tab>('available');
  const [available, setAvailable] = useState<AvailableTask[]>([]);
  const [active, setActive] = useState<ActiveTask | null>(null);
  const [stops, setStops] = useState<TaskStop[]>([]);
  const [history, setHistory] = useState<HistoryTask[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    setError('');

    try {
      const { data: auth, error: authError } =
        await supabase.auth.getUser();

      if (authError || !auth.user) {
        throw authError ?? new Error('Please sign in again.');
      }

      const userId = auth.user.id;

      const results = await Promise.all([
        supabase.rpc('rider_available_tasks'),
        supabase
          .from('rider_tasks')
          .select('*')
          .eq('rider_user_id', userId)
          .in('status', [
            'accepted',
            'picked_up',
            'in_progress',
            'review_required',
          ])
          .maybeSingle(),
        supabase
          .from('rider_tasks')
          .select('*')
          .eq('rider_user_id', userId)
          .in('status', ['delivered', 'returned', 'cancelled'])
          .order('accepted_at', { ascending: false }),
      ]);

      if (results[0].error) throw results[0].error;
      if (results[1].error) throw results[1].error;
      if (results[2].error) throw results[2].error;

      setAvailable((results[0].data ?? []) as AvailableTask[]);
      setActive((results[1].data ?? null) as ActiveTask | null);
      setHistory((results[2].data ?? []) as HistoryTask[]);

      const activeTask = results[1].data as ActiveTask | null;

      if (activeTask) {
        const { data, error: detailError } = await supabase.rpc(
          'rider_task_details',
          { p_task_id: activeTask.id },
        );

        if (detailError) throw detailError;
        setStops((data ?? []) as TaskStop[]);
      } else {
        setStops([]);
      }
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function acceptTask(task: AvailableTask) {
    if (!canAcceptTasks) {
      setError('Your Rider account must be approved before accepting deliveries.');
      return;
    }

    if (active) {
      setError('Complete your active task before accepting another.');
      return;
    }

    Alert.alert(
      'Confirm task acceptance',
      'By accepting, you commit to completing this delivery or every delivery in the batch. You cannot cancel an accepted task yourself. Emergencies require RABTA platform review and approval. Do you agree?',
      [
        { text: 'Go back', style: 'cancel' },
        {
          text: 'I agree and accept',
          onPress: () => {
            void performAcceptance(task);
          },
        },
      ],
    );
  }

  async function performAcceptance(task: AvailableTask) {
    setBusy(true);
    setError('');
    setNotice('');

    try {
      let sequence: string[] | null = null;
      let firstOrderId: string;

      if (task.task_type === 'single') {
        if (!task.order_id) {
          throw new Error('The delivery order ID is missing.');
        }
        firstOrderId = task.order_id;
      } else {
        const batchStops = task.routeOrder ?? task.orders ?? [];

        if (!batchStops.length) {
          throw new Error('This batch has no delivery stops.');
        }

        if (
          batchStops.some(
            stop =>
              stop.delivery_lat == null ||
              stop.delivery_lng == null,
          )
        ) {
          throw new Error(
            'Every batch destination needs a map location before acceptance.',
          );
        }

        sequence = batchStops.map(stop => stop.order_id);
        firstOrderId = sequence[0];
      }

      const { error: acceptError } = await supabase.rpc(
        'rider_accept_task',
        {
          p_order_id: firstOrderId,
          p_order_sequence: sequence,
        },
      );

      if (acceptError) throw acceptError;

      setNotice('Task accepted successfully.');
      setTab('active');
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  async function updateTask(action: 'pickup' | 'start_delivery') {
    if (!active) return;

    setBusy(true);
    setError('');
    setNotice('');

    try {
      const { error: updateError } = await supabase.rpc(
        'rider_task_action',
        {
          p_task_id: active.id,
          p_action: action,
          p_reason: '',
        },
      );

      if (updateError) throw updateError;

      setNotice('Task updated successfully.');
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  function renderAvailable(task: AvailableTask) {
    const batch = task.task_type === 'batch';
    const taskStops = task.routeOrder ?? task.orders ?? [];

    return (
      <View key={task.task_key} style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.cardTitle}>
            {batch
              ? `Bulk delivery ${task.batch_number ?? ''}`
              : `Order ${task.order_number ?? ''}`}
          </Text>
          <Text style={styles.tag}>
            {batch ? `${taskStops.length} stops` : 'Single'}
          </Text>
        </View>

        <Text style={styles.fieldLabel}>PICKUP</Text>
        <Text style={styles.address}>{task.pickup_address}</Text>

        {!batch && (
          <>
            <Text style={styles.fieldLabel}>DELIVERY</Text>
            <Text style={styles.address}>
              {task.delivery_address ?? 'Address unavailable'}
            </Text>
          </>
        )}

        {batch && taskStops.map((stop, index) => (
          <View key={stop.order_id} style={styles.stopRow}>
            <Text style={styles.stopNumber}>{index + 1}.</Text>
            <View style={{ flex: 1 }}>
              <Text style={styles.stopTitle}>
                {stop.order_number}
              </Text>
              <Text style={styles.muted}>
                {stop.delivery_address}
              </Text>
            </View>
          </View>
        ))}

        <Text style={styles.muted}>
          {task.schedule_type === 'scheduled'
            ? `Scheduled: ${task.scheduled_date ?? 'Date pending'}`
            : 'Instant / same-day delivery'}
        </Text>

        {task.window_start && (
          <Text style={styles.muted}>
            Delivery window: {task.window_start} – {task.window_end}
          </Text>
        )}

        {task.roadKm != null && (
          <Text style={styles.muted}>
            Route distance: {Number(task.roadKm).toFixed(1)} km
          </Text>
        )}

        <Button
          label={busy ? 'Please wait...' : 'Accept delivery'}
          disabled={busy || !canAcceptTasks || !!active}
          onPress={() => void acceptTask(task)}
        />
      </View>
    );
  }

  function renderActive() {
    if (!active) {
      return (
        <View style={styles.card}>
          <Text style={styles.heading}>No active delivery</Text>
          <Text style={styles.muted}>
            Accepted deliveries will appear here.
          </Text>
        </View>
      );
    }

    return (
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Your active delivery</Text>
        <Text style={styles.status}>{active.status.replace(/_/g, ' ')}</Text>
        <Text style={styles.muted}>
          Accepted: {new Date(active.accepted_at).toLocaleString()}
        </Text>

        <Text style={styles.fieldLabel}>DELIVERY STOPS</Text>

        {stops.map(stop => (
          <View key={stop.order_id} style={styles.stopCard}>
            <Text style={styles.stopTitle}>
              Stop {stop.stop_sequence} · {stop.order?.order_number ?? 'Order'}
            </Text>
            <Text style={styles.address}>
              {stop.order?.delivery_address ?? 'Address unavailable'}
            </Text>
            <Text style={styles.muted}>
              {stop.stop_status.replace(/_/g, ' ')}
            </Text>
            <View style={styles.stopActions}>
              <Pressable
                style={[styles.smallButton, busy && styles.disabled]}
                disabled={busy}
                onPress={() => pickupStop(stop)}
              >
                <Text style={styles.smallButtonText}>Confirm pickup</Text>
              </Pressable>
              <Pressable
                style={[styles.smallButton, styles.completeButton, busy && styles.disabled]}
                disabled={busy}
                onPress={() => completeStop(stop)}
              >
                <Text style={styles.smallButtonText}>Mark delivered</Text>
              </Pressable>
              <Pressable
                style={[styles.smallButton, styles.skipButton, busy && styles.disabled]}
                disabled={busy}
                onPress={() => skipStop(stop)}
              >
                <Text style={styles.smallButtonText}>Skip pickup</Text>
              </Pressable>
            </View>
          </View>
        ))}

        {active.status === 'accepted' && (
          <Button
            label="Confirm pickup"
            disabled={busy}
            onPress={() => void updateTask('pickup')}
          />
        )}

        {active.status === 'picked_up' && (
          <Button
            label="Start delivery"
            disabled={busy}
            onPress={() => void updateTask('start_delivery')}
          />
        )}

        {active.status === 'in_progress' && (
          <Text style={styles.notice}>
            Delivery is in progress. Complete each stop using the delivery workflow.
          </Text>
        )}
      </View>
    );
  }

  async function pickupStop(stop: TaskStop) {
    if (!active) return;

    Alert.alert(
      'Confirm package pickup',
      `Have you collected ${stop.order?.order_number ?? 'this package'} from the vendor?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Confirm pickup',
          onPress: () => {
            void (async () => {
              setBusy(true);
              setError('');
              try {
                const { error } = await supabase.rpc('rider_pickup_stop', {
                  p_task_id: active.id,
                  p_order_id: stop.order_id,
                });
                if (error) throw error;
                setNotice('Package pickup confirmed.');
                await refresh();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            })();
          },
        },
      ],
    );
  }

  async function skipStop(stop: TaskStop) {
    if (!active) return;

    const reasons = [
      'Vendor has no order',
      'Wrong order supplied',
      'Vendor gave incorrect address',
      'Vendor refuses to release order',
      'Vendor is closed',
      'Order already picked up',
      'Vendor mistreatment',
      'Unsafe pickup situation',
      'Vehicle breakdown',
      'Accident/emergency',
      'Other',
    ];

    Alert.alert(
      'Why are you skipping this pickup?',
      'Select the reason that best describes the situation.',
      [
        ...reasons.map((reason) => ({
          text: reason,
          onPress: () => {
            void (async () => {
              setBusy(true);
              setError('');
              try {
                const { error } = await supabase.rpc('rider_skip_stop', {
                  p_task_id: active.id,
                  p_order_id: stop.order_id,
                  p_reason: reason,
                });
                if (error) throw error;
                setNotice('Pickup skip request recorded.');
                await refresh();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            })();
          },
        })),
        { text: 'Cancel', style: 'cancel' },
      ],
    );
  }

  async function completeStop(stop: TaskStop) {
    if (!active) return;

    Alert.alert(
      'Confirm delivery',
      `Have you successfully delivered ${stop.order?.order_number ?? 'this package'} to the customer?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Mark delivered',
          onPress: () => {
            void (async () => {
              setBusy(true);
              setError('');
              try {
                const { error } = await supabase.rpc('rider_complete_stop', {
                  p_task_id: active.id,
                  p_order_id: stop.order_id,
                  p_result: 'delivered',
                  p_note: 'Delivered successfully',
                });
                if (error) throw error;
                setNotice('Delivery completion recorded.');
                await refresh();
              } catch (e) {
                setError(errorMessage(e));
              } finally {
                setBusy(false);
              }
            })();
          },
        },
      ],
    );
  }

  function renderHistory() {
    if (!history.length) {
      return (
        <View style={styles.card}>
          <Text style={styles.muted}>No completed task history yet.</Text>
        </View>
      );
    }

    return history.map(task => (
      <View key={task.id} style={styles.card}>
        <Text style={styles.cardTitle}>
          {task.task_type === 'batch' ? 'Bulk delivery' : 'Delivery task'}
        </Text>
        <Text style={styles.status}>
          {task.status.replace(/_/g, ' ')}
        </Text>
        <Text style={styles.muted}>
          Accepted: {new Date(task.accepted_at).toLocaleString()}
        </Text>
        {task.delivered_at && (
          <Text style={styles.muted}>
            Delivered: {new Date(task.delivered_at).toLocaleString()}
          </Text>
        )}
      </View>
    ));
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.brand}>RABTA</Text>
        <Text style={styles.headerSubtitle}>RIDER APP</Text>
      </View>

      <View style={styles.tabs}>
        {([
          ['available', 'Available'],
          ['active', 'Active'],
          ['history', 'History'],
        ] as const).map(([value, label]) => (
          <Pressable
            key={value}
            onPress={() => setTab(value)}
            style={[styles.tab, tab === value && styles.selectedTab]}
          >
            <Text style={[
              styles.tabText,
              tab === value && styles.selectedTabText,
            ]}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>

      {!canAcceptTasks && (
        <Text style={styles.notice}>
          Your account is awaiting approval. You may browse available deliveries, but cannot accept tasks yet.
        </Text>
      )}

      {!!error && <Text style={styles.error}>{error}</Text>}
      {!!notice && <Text style={styles.success}>{notice}</Text>}

      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator size="large" color="#173F35" />
          <Text style={styles.muted}>Loading your deliveries...</Text>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={styles.content}
          refreshControl={
            <RefreshControl refreshing={busy} onRefresh={() => void refresh()} />
          }
        >
          {tab === 'available' && (
            available.length
              ? available.map(renderAvailable)
              : <View style={styles.card}>
                  <Text style={styles.heading}>No available deliveries</Text>
                  <Text style={styles.muted}>
                    New delivery opportunities will appear here.
                  </Text>
                </View>
          )}

          {tab === 'active' && renderActive()}
          {tab === 'history' && renderHistory()}

          <Button
            label="Refresh"
            disabled={busy}
            onPress={() => void refresh()}
          />
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F7F7F5',
  },
  header: {
    backgroundColor: '#173F35',
    paddingTop: 54,
    paddingBottom: 22,
    paddingHorizontal: 22,
  },
  brand: {
    color: '#FFFFFF',
    fontSize: 27,
    fontWeight: '900',
    letterSpacing: 3,
  },
  headerSubtitle: {
    color: '#D7E8DF',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 2,
    marginTop: 4,
  },
  tabs: {
    flexDirection: 'row',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#E4E7E3',
  },
  tab: {
    flex: 1,
    paddingVertical: 15,
    alignItems: 'center',
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
  },
  selectedTab: {
    borderBottomColor: '#173F35',
  },
  tabText: {
    color: '#68716B',
    fontWeight: '600',
    fontSize: 13,
  },
  selectedTabText: {
    color: '#173F35',
    fontWeight: '800',
  },
  content: {
    padding: 16,
    paddingBottom: 40,
    gap: 14,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#E6E9E5',
    padding: 17,
    marginBottom: 12,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 15,
  },
  cardTitle: {
    color: '#202923',
    fontSize: 17,
    fontWeight: '800',
  },
  tag: {
    color: '#173F35',
    backgroundColor: '#E6F0EA',
    borderRadius: 20,
    paddingHorizontal: 10,
    paddingVertical: 5,
    fontSize: 11,
    fontWeight: '700',
  },
  fieldLabel: {
    color: '#78817A',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 1.2,
    marginTop: 15,
    marginBottom: 5,
  },
  address: {
    color: '#27322B',
    fontSize: 14,
    lineHeight: 21,
    fontWeight: '500',
  },
  muted: {
    color: '#737D75',
    fontSize: 12,
    lineHeight: 19,
    marginTop: 7,
  },
  stopRow: {
    flexDirection: 'row',
    paddingVertical: 9,
    borderBottomWidth: 1,
    borderBottomColor: '#EEF0ED',
  },
  stopNumber: {
    color: '#173F35',
    fontWeight: '800',
    marginRight: 10,
  },
  stopTitle: {
    color: '#26342C',
    fontSize: 13,
    fontWeight: '700',
  },
  stopCard: {
    padding: 12,
    backgroundColor: '#F7F8F6',
    borderRadius: 10,
    marginTop: 8,
  },
  stopActions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 12,
  },
  smallButton: {
    backgroundColor: '#173F35',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 9,
  },
  completeButton: {
    backgroundColor: '#276749',
  },
  skipButton: {
    backgroundColor: '#8A4B16',
  },
  smallButtonText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
  status: {
    color: '#173F35',
    fontWeight: '800',
    textTransform: 'capitalize',
    marginTop: 8,
  },
  heading: {
    color: '#26342C',
    fontSize: 17,
    fontWeight: '800',
  },
  button: {
    backgroundColor: '#173F35',
    paddingVertical: 14,
    paddingHorizontal: 18,
    borderRadius: 11,
    alignItems: 'center',
    marginTop: 17,
  },
  disabled: {
    opacity: 0.4,
  },
  buttonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
  notice: {
    color: '#805600',
    backgroundColor: '#FFF1D6',
    padding: 13,
    margin: 12,
    borderRadius: 10,
    lineHeight: 19,
  },
  error: {
    color: '#A42626',
    backgroundColor: '#FCE8E6',
    padding: 12,
    margin: 12,
    borderRadius: 10,
  },
  success: {
    color: '#17613D',
    backgroundColor: '#E4F3E9',
    padding: 12,
    margin: 12,
    borderRadius: 10,
  },
  loader: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
  },
});