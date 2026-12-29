import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import { COLORS } from '../theme';
import type { PortfolioActivity } from '../types';
import { formatRs, formatShortDate } from '../utils/format';

export function HistoryScreen() {
  const [activity, setActivity] = useState<PortfolioActivity | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setActivity(await api.getActivity());
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const confirmRemove = (title: string, message: string, remove: () => Promise<unknown>) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          try {
            await remove();
            await load();
          } catch (err) {
            Alert.alert('Could not remove', (err as Error).message);
          }
        },
      },
    ]);

  if (!activity) {
    return (
      <View style={styles.center}>
        {error ? <Text style={styles.muted}>{error}</Text> : <ActivityIndicator size="large" color={COLORS.primary} />}
      </View>
    );
  }

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      {error ? <Text style={styles.muted}>{error}</Text> : null}
      <Text style={styles.section}>Shares sold</Text>
      {activity.sales.length === 0 ? <Text style={styles.muted}>No sales recorded yet.</Text> : null}
      {activity.sales.map((s) => (
        <View key={s.id} style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.symbol}>{s.symbol}</Text>
            <Text style={[styles.amount, { color: s.netProfit >= 0 ? COLORS.primary : COLORS.danger }]}>
              {formatRs(s.netProfit, true)}
            </Text>
          </View>
          <Text style={styles.muted}>
            {s.units} units at {formatRs(s.sellPrice)} on {formatShortDate(s.soldAt)}
          </Text>
          <Text style={styles.muted}>
            Received {formatRs(s.netReceived)} • Estimated fees {formatRs(s.fees)} and tax {formatRs(s.cgt)}
          </Text>
          <TouchableOpacity
            onPress={() =>
              confirmRemove('Undo this sale?', `${s.units} ${s.symbol} units will return to your portfolio.`, () =>
                api.deleteSale(s.id),
              )
            }
          >
            <Text style={styles.remove}>Undo sale</Text>
          </TouchableOpacity>
        </View>
      ))}

      <Text style={styles.section}>Cash dividends</Text>
      {activity.dividends.length === 0 ? <Text style={styles.muted}>No dividends recorded yet.</Text> : null}
      {activity.dividends.map((d) => (
        <View key={d.id} style={styles.card}>
          <View style={styles.row}>
            <Text style={styles.symbol}>{d.symbol}</Text>
            <Text style={[styles.amount, { color: COLORS.primary }]}>{formatRs(d.amount, true)}</Text>
          </View>
          <Text style={styles.muted}>{formatShortDate(d.receivedAt)}</Text>
          <TouchableOpacity
            onPress={() =>
              confirmRemove('Remove this dividend?', `${d.symbol}: ${formatRs(d.amount)}`, () =>
                api.deleteDividend(d.id),
              )
            }
          >
            <Text style={styles.remove}>Remove</Text>
          </TouchableOpacity>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 16, paddingBottom: 36 },
  center: { flex: 1, backgroundColor: COLORS.bg, justifyContent: 'center', alignItems: 'center', padding: 24 },
  section: { color: COLORS.text, fontSize: 16, fontWeight: '700', marginTop: 8, marginBottom: 8 },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 10,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  symbol: { color: COLORS.text, fontSize: 16, fontWeight: '800' },
  amount: { fontSize: 15, fontWeight: '700' },
  muted: { color: COLORS.textMuted, fontSize: 12, lineHeight: 18, marginTop: 2 },
  remove: { color: COLORS.danger, fontSize: 13, fontWeight: '700', marginTop: 8 },
});
