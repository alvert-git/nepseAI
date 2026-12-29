import React, { useCallback, useEffect, useState } from 'react';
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
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { triggerLocalPriceAlert } from '../services/notifications';
import { COLORS } from '../theme';
import type { HoldingAction, HoldingLotItem, MarketOverview, PortfolioSnapshot, ShareSummary } from '../types';
import { formatPct, formatRs } from '../utils/format';
import { AddShareModal } from './AddShareModal';
import { ACTION_COLOR, ACTION_LABEL } from './AdviceCard';

export type PortfolioStackParamList = {
  PortfolioHome: undefined;
  ShareDetail: { symbol: string };
  History: undefined;
};

interface Props {
  navigation: NativeStackNavigationProp<PortfolioStackParamList, 'PortfolioHome'>;
}

export function PortfolioScreen({ navigation }: Props) {
  const [snapshot, setSnapshot] = useState<PortfolioSnapshot | null>(null);
  const [overview, setOverview] = useState<MarketOverview | null>(null);
  const [verdicts, setVerdicts] = useState<Record<string, HoldingAction>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [editingLot, setEditingLot] = useState<HoldingLotItem | null>(null);
  const [notifiedSymbols, setNotifiedSymbols] = useState<Record<string, boolean>>({});

  const loadData = useCallback(
    async (forceRefresh = false) => {
      try {
        setError(null);
        const [port, mkt] = await Promise.all([
          api.getPortfolio(forceRefresh),
          api.getMarketOverview(forceRefresh),
        ]);
        setSnapshot(port);
        setOverview(mkt);
        // Verdicts are an extra; the portfolio still shows when they are unavailable.
        api
          .getAllAdvice()
          .then(({ items }) => setVerdicts(Object.fromEntries(items.map((i) => [i.symbol, i.action]))))
          .catch(() => {});

        // Local alert fallback if any share crossed target while refreshing
        for (const s of port.shares) {
          if (s.anyTargetReached && !notifiedSymbols[s.symbol]) {
            setNotifiedSymbols((prev) => ({ ...prev, [s.symbol]: true }));
            triggerLocalPriceAlert(s.symbol, s.ltp, s.nearestTargetPrice).catch(() => {});
          }
        }
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [notifiedSymbols],
  );

  useFocusEffect(
    useCallback(() => {
      loadData(false);
    }, [loadData]),
  );

  useEffect(() => {
    const id = setInterval(() => {
      loadData(false);
    }, 60_000);
    return () => clearInterval(id);
  }, [loadData]);

  const onRefresh = () => {
    setRefreshing(true);
    loadData(true);
  };

  const closeForm = () => {
    setShowAdd(false);
    setEditingLot(null);
  };

  const editShare = (item: ShareSummary) => {
    if (item.lots.length === 1) setEditingLot(item.lots[0]);
    else {
      Alert.alert(
        `${item.symbol} has ${item.lots.length} purchases`,
        'Open the share to choose which purchase to edit.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open', onPress: () => navigation.navigate('ShareDetail', { symbol: item.symbol }) },
        ],
      );
    }
  };

  const deleteShare = (item: ShareSummary) =>
    Alert.alert(
      `Delete ${item.symbol}?`,
      `This removes all ${item.totalUnits} units${item.lots.length > 1 ? ` (${item.lots.length} purchases)` : ''}. If you sold them, open the share and use Record sale instead.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              for (const lot of item.lots) await api.deleteLot(lot.id);
            } catch (err) {
              Alert.alert('Delete failed', (err as Error).message);
            }
            loadData(false);
          },
        },
      ],
    );

  const renderShareItem = ({ item }: { item: ShareSummary }) => {
    const dayColor = item.todaysProfitLoss >= 0 ? COLORS.primary : COLORS.danger;
    const netColor = item.netProfitLoss >= 0 ? COLORS.primary : COLORS.danger;
    const progress =
      item.nearestTargetPrice > item.weightedAvgBuy
        ? Math.max(
            0,
            Math.min(
              100,
              ((item.ltp - item.weightedAvgBuy) /
                (item.nearestTargetPrice - item.weightedAvgBuy)) *
                100,
            ),
          )
        : 100;

    return (
      <TouchableOpacity
        style={[
          styles.shareCard,
          item.anyTargetReached && { borderColor: COLORS.gold },
        ]}
        onPress={() => navigation.navigate('ShareDetail', { symbol: item.symbol })}
      >
        <View style={styles.cardTop}>
          <View style={{ flex: 1 }}>
            <View style={styles.symRow}>
              <Text style={styles.symbol}>{item.symbol}</Text>
              {item.anyTargetReached ? (
                <View style={styles.targetBadge}>
                  <Text style={styles.targetBadgeText}>TARGET HIT</Text>
                </View>
              ) : null}
              {verdicts[item.symbol] ? (
                <View
                  style={[styles.targetBadge, { backgroundColor: `${ACTION_COLOR[verdicts[item.symbol]]}22` }]}
                >
                  <Text style={[styles.targetBadgeText, { color: ACTION_COLOR[verdicts[item.symbol]] }]}>
                    {ACTION_LABEL[verdicts[item.symbol]]}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text style={styles.companyName} numberOfLines={1}>
              {item.companyName}
            </Text>
            <Text style={styles.metaText}>
              {item.totalUnits} kitta • Buy Avg {formatRs(item.weightedAvgBuy)}
            </Text>
          </View>

          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.ltp}>{formatRs(item.ltp)}</Text>
            <Text
              style={[
                styles.dayChange,
                { color: item.dayChangePct >= 0 ? COLORS.primary : COLORS.danger },
              ]}
            >
              {formatPct(item.dayChangePct)} today
            </Text>
          </View>
        </View>

        <View style={styles.pnlRow}>
          <View style={styles.pnlBox}>
            <Text style={styles.pnlLabel}>Today&apos;s P&amp;L</Text>
            <Text style={[styles.pnlValue, { color: dayColor }]}>
              {formatRs(item.todaysProfitLoss, true)} ({formatPct(item.todaysProfitLossPct)})
            </Text>
          </View>
          <View style={[styles.pnlBox, { alignItems: 'flex-end' }]}>
            <Text style={styles.pnlLabel}>Net P&amp;L (after NEPSE fees)</Text>
            <Text style={[styles.pnlValue, { color: netColor }]}>
              {formatRs(item.netProfitLoss, true)} ({formatPct(item.netProfitLossPct)})
            </Text>
          </View>
        </View>

        <View style={styles.targetSection}>
          <View style={styles.targetHeader}>
            <Text style={styles.targetLabel}>
              Sell Target: {formatRs(item.nearestTargetPrice)}
            </Text>
            <Text style={styles.targetPct}>{Math.round(progress)}%</Text>
          </View>
          <View style={styles.progressBg}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${progress}%`,
                  backgroundColor: item.anyTargetReached ? COLORS.gold : COLORS.primary,
                },
              ]}
            />
          </View>
        </View>

        <View style={styles.cardActions}>
          <TouchableOpacity hitSlop={8} onPress={() => editShare(item)}>
            <Text style={styles.editText}>Edit</Text>
          </TouchableOpacity>
          <TouchableOpacity hitSlop={8} onPress={() => deleteShare(item)}>
            <Text style={styles.deleteText}>Delete</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    );
  };

  if (loading && !snapshot) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.primary} />
        <Text style={styles.loadingText}>Fetching live NEPSE portfolio...</Text>
      </View>
    );
  }

  const summary = snapshot?.summary;
  const todayPos = (summary?.totalTodaysProfitLoss ?? 0) >= 0;
  const netPos = (summary?.totalNetProfitLoss ?? 0) >= 0;

  return (
    <View style={styles.root}>
      <FlatList
        data={snapshot?.shares ?? []}
        keyExtractor={(item) => item.symbol}
        renderItem={renderShareItem}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={COLORS.primary}
          />
        }
        contentContainerStyle={styles.listContent}
        ListHeaderComponent={
          <View>
            <View style={styles.topBar}>
              <View>
                <Text style={styles.headerTitle}>My NEPSE Portfolio</Text>
                <Text style={styles.marketPill}>
                  {overview?.statusLabel || 'NEPSE'}
                  {overview?.nepseIndex ? ` • Index ${overview.nepseIndex.toFixed(2)}` : ''}
                </Text>
              </View>
              <TouchableOpacity style={styles.addBtn} onPress={() => setShowAdd(true)}>
                <Text style={styles.addBtnText}>+ Add Share</Text>
              </TouchableOpacity>
            </View>

            {error ? <Text style={styles.errorText}>{error}</Text> : null}

            <View style={styles.summaryCard}>
              <Text style={styles.summaryLabel}>Net Portfolio Value (Take-Home)</Text>
              <Text style={styles.summaryValue}>
                {formatRs(summary?.totalNetReceivable ?? 0)}
              </Text>
              <Text style={styles.investedText}>
                Invested (incl. buy fees): {formatRs(summary?.totalInvested ?? 0)}
              </Text>

              <View style={styles.summaryGrid}>
                <View style={styles.summaryStat}>
                  <Text style={styles.statLabel}>Today&apos;s P&amp;L</Text>
                  <Text
                    style={[
                      styles.statValue,
                      { color: todayPos ? COLORS.primary : COLORS.danger },
                    ]}
                  >
                    {formatRs(summary?.totalTodaysProfitLoss ?? 0, true)}
                  </Text>
                  <Text
                    style={[
                      styles.statSub,
                      { color: todayPos ? COLORS.primary : COLORS.danger },
                    ]}
                  >
                    {formatPct(summary?.totalTodaysProfitLossPct ?? 0)}
                  </Text>
                </View>

                <View style={styles.summaryStat}>
                  <Text style={styles.statLabel}>Total Net P&amp;L</Text>
                  <Text
                    style={[
                      styles.statValue,
                      { color: netPos ? COLORS.primary : COLORS.danger },
                    ]}
                  >
                    {formatRs(summary?.totalNetProfitLoss ?? 0, true)}
                  </Text>
                  <Text
                    style={[
                      styles.statSub,
                      { color: netPos ? COLORS.primary : COLORS.danger },
                    ]}
                  >
                    {formatPct(summary?.totalNetProfitLossPct ?? 0)}
                  </Text>
                </View>
              </View>

              <TouchableOpacity style={styles.historyRow} onPress={() => navigation.navigate('History')}>
                <Text style={styles.investedText}>
                  Sold: {formatRs(summary?.realisedProfit ?? 0, true)} • Dividends:{' '}
                  {formatRs(summary?.dividendsReceived ?? 0, true)}
                </Text>
                <Text style={styles.historyTotal}>
                  Total return: {formatRs(summary?.totalReturn ?? 0, true)} • View history
                </Text>
              </TouchableOpacity>

              <Text style={styles.sourceFootnote}>
                Data: {summary?.marketSource || 'nepse'}
                {summary?.marketStale ? ' (cached)' : ' • Live'} •{' '}
                {summary?.targetsReachedCount || 0} target(s) hit
              </Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <View style={styles.emptyBox}>
            <Text style={styles.emptyTitle}>No shares added yet</Text>
            <Text style={styles.emptySub}>
              Tap &quot;+ Add Share&quot; to enter your NEPSE holdings, buying price, and target selling price.
            </Text>
          </View>
        }
      />

      {showAdd || editingLot ? (
        <AddShareModal
          lot={editingLot ?? undefined}
          onClose={closeForm}
          onSaved={() => {
            closeForm();
            loadData(true);
          }}
        />
      ) : null}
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
  loadingText: { color: COLORS.textMuted, marginTop: 10 },
  listContent: { padding: 16, paddingBottom: 36 },
  topBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  headerTitle: { color: COLORS.text, fontSize: 22, fontWeight: '800' },
  marketPill: { color: COLORS.accent, fontSize: 12, marginTop: 2, fontWeight: '600' },
  addBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
  },
  addBtnText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  errorText: { color: COLORS.danger, marginBottom: 10, fontSize: 13 },
  summaryCard: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 16,
  },
  summaryLabel: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
  summaryValue: { color: COLORS.text, fontSize: 28, fontWeight: '800', marginTop: 4 },
  investedText: { color: COLORS.textMuted, fontSize: 12, marginTop: 4 },
  summaryGrid: {
    flexDirection: 'row',
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    gap: 12,
  },
  summaryStat: { flex: 1 },
  statLabel: { color: COLORS.textMuted, fontSize: 12 },
  statValue: { fontSize: 17, fontWeight: '700', marginTop: 2 },
  statSub: { fontSize: 12, fontWeight: '600' },
  cardActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 24, marginTop: 12 },
  editText: { color: COLORS.accent, fontSize: 13, fontWeight: '700' },
  deleteText: { color: COLORS.danger, fontSize: 13, fontWeight: '700' },
  historyRow: { marginTop: 14, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.border },
  historyTotal: { color: COLORS.accent, fontSize: 13, fontWeight: '700', marginTop: 4 },
  sourceFootnote: { color: COLORS.textMuted, fontSize: 11, marginTop: 12 },
  shareCard: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 12,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between' },
  symRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  symbol: { color: COLORS.text, fontSize: 18, fontWeight: '800' },
  targetBadge: {
    backgroundColor: COLORS.goldBg,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  targetBadgeText: { color: COLORS.gold, fontSize: 10, fontWeight: '800' },
  companyName: { color: COLORS.textMuted, fontSize: 12, marginTop: 2 },
  metaText: { color: COLORS.textMuted, fontSize: 12, marginTop: 4 },
  ltp: { color: COLORS.text, fontSize: 17, fontWeight: '700' },
  dayChange: { fontSize: 12, fontWeight: '700', marginTop: 2 },
  pnlRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
  },
  pnlBox: { flex: 1 },
  pnlLabel: { color: COLORS.textMuted, fontSize: 11 },
  pnlValue: { fontSize: 13, fontWeight: '700', marginTop: 2 },
  targetSection: { marginTop: 10 },
  targetHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 },
  targetLabel: { color: COLORS.textMuted, fontSize: 11 },
  targetPct: { color: COLORS.accent, fontSize: 11, fontWeight: '700' },
  progressBg: {
    height: 6,
    borderRadius: 3,
    backgroundColor: COLORS.bg,
    overflow: 'hidden',
  },
  progressFill: { height: 6, borderRadius: 3 },
  emptyBox: {
    backgroundColor: COLORS.card,
    borderRadius: 14,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  emptyTitle: { color: COLORS.text, fontSize: 16, fontWeight: '700', marginBottom: 6 },
  emptySub: { color: COLORS.textMuted, textAlign: 'center', fontSize: 13, lineHeight: 19 },
});
