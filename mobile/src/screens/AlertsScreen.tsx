import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import {
  setupPushNotifications,
  type PushRegistrationStatus,
} from '../services/notifications';
import { COLORS } from '../theme';
import type { PriceAlertLog } from '../types';
import { formatRs, formatShortDate } from '../utils/format';

export function AlertsScreen() {
  const [alerts, setAlerts] = useState<PriceAlertLog[]>([]);
  const [pushStatus, setPushStatus] = useState<PushRegistrationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const loadAlerts = useCallback(async () => {
    try {
      const [res, status] = await Promise.all([
        api.getAlerts(),
        setupPushNotifications(),
      ]);
      setAlerts(res.alerts);
      setPushStatus(status);
      if (res.alerts.some((a) => !a.read)) {
        api.markAlertsRead().catch(() => {});
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAlerts();
    }, [loadAlerts]),
  );

  const checkNow = async () => {
    try {
      setBusy(true);
      const res = await api.checkAlertsNow();
      await loadAlerts();
      Alert.alert(
        'Target Check Complete',
        `Checked ${res.checkedLots} lots. Triggered ${res.triggeredCount} alert(s), sent ${res.pushesSent} push notification(s).`,
      );
    } catch (err) {
      Alert.alert('Check Failed', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const sendTest = async () => {
    try {
      setBusy(true);
      const res = await api.sendTestPush();
      Alert.alert('Test Push', `Dispatched to ${res.sent}/${res.devicesCount} device(s).`);
    } catch (err) {
      Alert.alert('Test Push Info', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <FlatList
        data={alerts}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl
            refreshing={false}
            onRefresh={loadAlerts}
            tintColor={COLORS.primary}
          />
        }
        contentContainerStyle={styles.content}
        ListHeaderComponent={
          <View>
            <View style={styles.statusCard}>
              <Text style={styles.title}>Price Target Notifications</Text>
              <Text style={styles.note}>
                {pushStatus?.note || 'Checking notification permissions...'}
              </Text>
              <View style={styles.btnRow}>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={checkNow}
                  disabled={busy}
                >
                  <Text style={styles.btnText}>Check Targets Now</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.secondaryBtn}
                  onPress={sendTest}
                  disabled={busy}
                >
                  <Text style={styles.secondaryText}>Test Push</Text>
                </TouchableOpacity>
              </View>
            </View>
            <Text style={styles.sectionLabel}>Triggered Alert History</Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={styles.alertCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.sym}>{item.symbol}</Text>
              <Text style={styles.date}>{formatShortDate(item.createdAt)}</Text>
            </View>
            <Text style={styles.msg}>{item.message}</Text>
            <Text style={styles.meta}>
              Target: {formatRs(item.targetPrice)} • Triggered: {formatRs(item.triggeredPrice)}{' '}
              {item.pushSent ? '• Push Sent' : '• In-App Log'}
            </Text>
          </View>
        )}
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyText}>
              No price target alerts triggered yet. Your server polls NEPSE automatically during market hours (Sun–Thu, 11:00–15:00 NST).
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  center: {
    flex: 1,
    backgroundColor: COLORS.bg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  content: { padding: 16, paddingBottom: 36 },
  statusCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 16,
  },
  title: { color: COLORS.text, fontSize: 18, fontWeight: '800' },
  note: { color: COLORS.textMuted, fontSize: 13, marginTop: 6, lineHeight: 19 },
  btnRow: { flexDirection: 'row', gap: 10, marginTop: 14 },
  primaryBtn: {
    flex: 1,
    backgroundColor: COLORS.primary,
    borderRadius: 10,
    paddingVertical: 11,
    alignItems: 'center',
  },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.cardElevated,
    borderRadius: 10,
    paddingHorizontal: 16,
    paddingVertical: 11,
    alignItems: 'center',
  },
  secondaryText: { color: COLORS.accent, fontWeight: '700', fontSize: 13 },
  sectionLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    marginBottom: 8,
  },
  alertCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.gold,
    marginBottom: 10,
  },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between' },
  sym: { color: COLORS.gold, fontSize: 16, fontWeight: '800' },
  date: { color: COLORS.textMuted, fontSize: 12 },
  msg: { color: COLORS.text, fontSize: 14, marginTop: 4, lineHeight: 19 },
  meta: { color: COLORS.textMuted, fontSize: 12, marginTop: 6 },
  emptyBox: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 20,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyText: { color: COLORS.textMuted, fontSize: 13, lineHeight: 20, textAlign: 'center' },
});
