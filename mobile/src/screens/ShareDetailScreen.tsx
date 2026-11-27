import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { RouteProp } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { api } from '../api/client';
import { COLORS } from '../theme';
import type {
  CompanyIntel,
  CompanyNewsItem,
  ShareAiRecommendation,
  ShareSummary,
} from '../types';
import { formatPct, formatRs } from '../utils/format';
import type { PortfolioStackParamList } from './PortfolioScreen';

interface Props {
  route: RouteProp<PortfolioStackParamList, 'ShareDetail'>;
  navigation: NativeStackNavigationProp<PortfolioStackParamList, 'ShareDetail'>;
}

type IntelTab = 'ALL' | 'NEWS' | 'EVENT' | 'ANNOUNCEMENT';

export function ShareDetailScreen({ route, navigation }: Props) {
  const { symbol } = route.params;
  const [share, setShare] = useState<ShareSummary | null>(null);
  const [intel, setIntel] = useState<CompanyIntel | null>(null);
  const [aiAdvice, setAiAdvice] = useState<ShareAiRecommendation | null>(null);
  const [activeTab, setActiveTab] = useState<IntelTab>('ALL');
  const [loading, setLoading] = useState(true);
  const [aiLoading, setAiLoading] = useState(false);
  const [editingLotId, setEditingLotId] = useState<string | null>(null);
  const [newTargetInput, setNewTargetInput] = useState('');

  const loadAll = useCallback(
    async (refresh = false) => {
      try {
        const [detailRes, intelRes] = await Promise.all([
          api.getShareDetail(symbol, refresh),
          api.getCompanyIntel(symbol, refresh),
        ]);
        setShare(detailRes.share);
        setIntel(intelRes);
      } catch (err) {
        Alert.alert('Error', (err as Error).message);
      } finally {
        setLoading(false);
      }
    },
    [symbol],
  );

  useEffect(() => {
    navigation.setOptions({ title: `${symbol} Details` });
    loadAll(false);
  }, [loadAll, navigation, symbol]);

  const askGemini = async () => {
    try {
      setAiLoading(true);
      const res = await api.analyzeShare(symbol);
      setAiAdvice(res);
    } catch (err) {
      Alert.alert('Gemini AI Error', (err as Error).message);
    } finally {
      setAiLoading(false);
    }
  };

  const saveTargetPrice = async (lotId: string) => {
    const val = Number(newTargetInput);
    if (!Number.isFinite(val) || val <= 0) {
      Alert.alert('Invalid Price', 'Enter a positive target selling price.');
      return;
    }
    try {
      await api.updateLot(lotId, { targetSellPrice: val });
      setEditingLotId(null);
      await loadAll(false);
    } catch (err) {
      Alert.alert('Update Failed', (err as Error).message);
    }
  };

  const removeLot = (lotId: string) => {
    Alert.alert('Delete Holding Lot', 'Remove this share lot from your portfolio?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await api.deleteLot(lotId);
            if ((share?.lots.length ?? 0) <= 1) {
              navigation.goBack();
            } else {
              await loadAll(false);
            }
          } catch (err) {
            Alert.alert('Delete Failed', (err as Error).message);
          }
        },
      },
    ]);
  };

  if (loading || !share) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  const allItems: CompanyNewsItem[] = [
    ...(intel?.events || []),
    ...(intel?.announcements || []),
    ...(intel?.news || []),
  ];
  const filteredItems =
    activeTab === 'ALL'
      ? allItems
      : allItems.filter((i) => i.category === activeTab);

  const actionColor =
    aiAdvice?.action === 'SELL'
      ? COLORS.danger
      : aiAdvice?.action === 'PARTIAL_SELL'
        ? COLORS.gold
        : COLORS.primary;

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      {/* Live Price Card */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.symbol}>{share.symbol}</Text>
            <Text style={styles.companyName}>{share.companyName}</Text>
          </View>
          <View style={{ alignItems: 'flex-end' }}>
            <Text style={styles.ltp}>{formatRs(share.ltp)}</Text>
            <Text
              style={{
                color: share.dayChangePct >= 0 ? COLORS.primary : COLORS.danger,
                fontWeight: '700',
              }}
            >
              {formatPct(share.dayChangePct)}
            </Text>
          </View>
        </View>

        <View style={styles.metricsGrid}>
          <Metric label="Open" value={formatRs(share.quote?.openPrice)} />
          <Metric label="High" value={formatRs(share.quote?.highPrice)} />
          <Metric label="Low" value={formatRs(share.quote?.lowPrice)} />
          <Metric label="Prev Close" value={formatRs(share.previousClose)} />
        </View>

        <View style={styles.metricsGrid}>
          <Metric label="Total Units" value={`${share.totalUnits}`} />
          <Metric label="Buy Avg" value={formatRs(share.weightedAvgBuy)} />
          <Metric
            label="Today's P&L"
            value={formatRs(share.todaysProfitLoss, true)}
            color={share.todaysProfitLoss >= 0 ? COLORS.primary : COLORS.danger}
          />
          <Metric
            label="Net P&L"
            value={formatRs(share.netProfitLoss, true)}
            color={share.netProfitLoss >= 0 ? COLORS.primary : COLORS.danger}
          />
        </View>
      </View>

      {/* Gemini AI Sell/Hold Advisor */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>Gemini AI Sell/Hold Advisor</Text>
          <TouchableOpacity
            style={styles.aiBtn}
            onPress={askGemini}
            disabled={aiLoading}
          >
            {aiLoading ? (
              <ActivityIndicator color="#fff" size="small" />
            ) : (
              <Text style={styles.aiBtnText}>
                {aiAdvice ? 'Re-Analyze' : 'Analyze Now'}
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {aiAdvice ? (
          <View style={{ marginTop: 12 }}>
            <View style={styles.aiHeaderRow}>
              <View style={[styles.badge, { backgroundColor: `${actionColor}22` }]}>
                <Text style={[styles.badgeText, { color: actionColor }]}>
                  {aiAdvice.action} ({aiAdvice.confidence})
                </Text>
              </View>
              {aiAdvice.suggestedSellPriceMin && aiAdvice.suggestedSellPriceMax ? (
                <Text style={styles.suggestedPrice}>
                  Target: Rs. {aiAdvice.suggestedSellPriceMin} – {aiAdvice.suggestedSellPriceMax}
                </Text>
              ) : null}
            </View>

            <Text style={styles.aiHeadline}>{aiAdvice.headline}</Text>
            <Text style={styles.aiSubHeader}>Key Reasoning</Text>
            {aiAdvice.reasoning.map((r, idx) => (
              <Text key={idx} style={styles.bullet}>
                • {r}
              </Text>
            ))}

            {aiAdvice.newsImpactSummary ? (
              <>
                <Text style={styles.aiSubHeader}>News &amp; Events Impact</Text>
                <Text style={styles.bodyText}>{aiAdvice.newsImpactSummary}</Text>
              </>
            ) : null}

            {aiAdvice.taxOptimizationTip ? (
              <View style={styles.taxTipBox}>
                <Text style={styles.taxTipText}>
                  Tax Tip: {aiAdvice.taxOptimizationTip}
                </Text>
              </View>
            ) : null}

            <Text style={styles.disclaimer}>
              Model: {aiAdvice.modelUsed} • {aiAdvice.disclaimer}
            </Text>
          </View>
        ) : (
          <Text style={styles.mutedNote}>
            Tap &quot;Analyze Now&quot; to let Gemini evaluate your buy price, CGT holding period, target price, and latest {symbol} news/announcements.
          </Text>
        )}
      </View>

      {/* Lots & NEPSE Fee/Tax Breakdown */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Your Lots &amp; NEPSE Tax Breakdown</Text>
        {share.lots.map((lot) => (
          <View key={lot.id} style={styles.lotBox}>
            <View style={styles.rowBetween}>
              <Text style={styles.lotTitle}>
                {lot.units} kitta @ {formatRs(lot.buyPrice)}
              </Text>
              <Text style={styles.cgtTag}>
                {lot.valuation.holdingDays}d •{' '}
                {(lot.valuation.cgtRate * 100).toFixed(2)}% CGT
              </Text>
            </View>

            <Text style={styles.lotMeta}>
              Break-even: {formatRs(lot.valuation.breakEvenSellPrice)} • Net P&amp;L:{' '}
              {formatRs(lot.valuation.netProfitLoss, true)}
            </Text>
            <Text style={styles.lotMeta}>
              Sell Target: {formatRs(lot.targetSellPrice)} (Est. Net Profit at target:{' '}
              {formatRs(lot.targetValuation.netProfitLoss, true)})
            </Text>

            {editingLotId === lot.id ? (
              <View style={styles.editRow}>
                <TextInput
                  style={styles.editInput}
                  value={newTargetInput}
                  onChangeText={setNewTargetInput}
                  keyboardType="decimal-pad"
                  placeholder="New target Rs."
                  placeholderTextColor={COLORS.textMuted}
                />
                <TouchableOpacity
                  style={styles.smallBtn}
                  onPress={() => saveTargetPrice(lot.id)}
                >
                  <Text style={styles.smallBtnText}>Save</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.smallBtnOutline}
                  onPress={() => setEditingLotId(null)}
                >
                  <Text style={styles.smallBtnOutlineText}>Cancel</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.lotActions}>
                <TouchableOpacity
                  onPress={() => {
                    setEditingLotId(lot.id);
                    setNewTargetInput(String(lot.targetSellPrice));
                  }}
                >
                  <Text style={styles.linkAction}>Edit Target Price</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => removeLot(lot.id)}>
                  <Text style={[styles.linkAction, { color: COLORS.danger }]}>
                    Delete Lot
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ))}
      </View>

      {/* News, Events & Announcements */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.sectionTitle}>News, Events &amp; Announcements</Text>
          <TouchableOpacity onPress={() => loadAll(true)}>
            <Text style={styles.linkAction}>Refresh</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.filterRow}>
          {(['ALL', 'NEWS', 'EVENT', 'ANNOUNCEMENT'] as IntelTab[]).map((tab) => (
            <TouchableOpacity
              key={tab}
              style={[styles.filterPill, activeTab === tab && styles.filterPillActive]}
              onPress={() => setActiveTab(tab)}
            >
              <Text
                style={[
                  styles.filterText,
                  activeTab === tab && styles.filterTextActive,
                ]}
              >
                {tab}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {intel?.dividends?.length ? (
          <View style={styles.divBox}>
            <Text style={styles.aiSubHeader}>Dividend History</Text>
            {intel.dividends.slice(0, 4).map((d, i) => (
              <Text key={i} style={styles.divRow}>
                FY {d.fiscalYear}: Bonus {d.bonusSharePct || '0%'} | Cash{' '}
                {d.cashDividendPct || '0%'} (Total {d.totalDividendPct || '-'})
              </Text>
            ))}
          </View>
        ) : null}

        {filteredItems.length === 0 ? (
          <Text style={styles.mutedNote}>
            No recent {activeTab.toLowerCase()} entries found for {symbol} right now.
          </Text>
        ) : (
          filteredItems.map((item) => (
            <TouchableOpacity
              key={item.id}
              style={styles.newsItem}
              onPress={() => Linking.openURL(item.url)}
            >
              <View style={styles.rowBetween}>
                <Text style={styles.newsCat}>{item.category}</Text>
                <Text style={styles.newsDate}>
                  {item.publishedAt || item.source}
                </Text>
              </View>
              <Text style={styles.newsTitle}>{item.title}</Text>
              <Text style={styles.newsSource}>Tap to open on {item.source}</Text>
            </TouchableOpacity>
          ))
        )}
      </View>
    </ScrollView>
  );
}

function Metric({
  label,
  value,
  color,
}: {
  label: string;
  value: string;
  color?: string;
}) {
  return (
    <View style={styles.metricBox}>
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={[styles.metricValue, color ? { color } : null]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 16, paddingBottom: 36 },
  center: {
    flex: 1,
    backgroundColor: COLORS.bg,
    justifyContent: 'center',
    alignItems: 'center',
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  symbol: { color: COLORS.text, fontSize: 22, fontWeight: '800' },
  companyName: { color: COLORS.textMuted, fontSize: 13, marginTop: 2 },
  ltp: { color: COLORS.text, fontSize: 22, fontWeight: '800' },
  metricsGrid: { flexDirection: 'row', marginTop: 14, gap: 8 },
  metricBox: { flex: 1 },
  metricLabel: { color: COLORS.textMuted, fontSize: 11 },
  metricValue: { color: COLORS.text, fontSize: 13, fontWeight: '700', marginTop: 2 },
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  aiBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
  },
  aiBtnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  aiHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  badgeText: { fontWeight: '800', fontSize: 12 },
  suggestedPrice: { color: COLORS.gold, fontWeight: '700', fontSize: 13 },
  aiHeadline: { color: COLORS.text, fontSize: 15, fontWeight: '700', marginBottom: 6 },
  aiSubHeader: {
    color: COLORS.accent,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 8,
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  bullet: { color: COLORS.text, fontSize: 13, lineHeight: 19, marginBottom: 3 },
  bodyText: { color: COLORS.text, fontSize: 13, lineHeight: 19 },
  taxTipBox: {
    backgroundColor: COLORS.accentBg,
    padding: 10,
    borderRadius: 10,
    marginTop: 10,
  },
  taxTipText: { color: COLORS.accent, fontSize: 12, lineHeight: 18 },
  disclaimer: { color: COLORS.textMuted, fontSize: 11, marginTop: 10 },
  mutedNote: { color: COLORS.textMuted, fontSize: 13, marginTop: 8, lineHeight: 19 },
  lotBox: {
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 10,
  },
  lotTitle: { color: COLORS.text, fontWeight: '700', fontSize: 14 },
  cgtTag: { color: COLORS.accent, fontSize: 12, fontWeight: '600' },
  lotMeta: { color: COLORS.textMuted, fontSize: 12, marginTop: 4 },
  lotActions: { flexDirection: 'row', gap: 16, marginTop: 8 },
  linkAction: { color: COLORS.accent, fontWeight: '700', fontSize: 13 },
  editRow: { flexDirection: 'row', gap: 8, marginTop: 8, alignItems: 'center' },
  editInput: {
    flex: 1,
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    color: COLORS.text,
  },
  smallBtn: {
    backgroundColor: COLORS.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
  },
  smallBtnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  smallBtnOutline: {
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 8,
  },
  smallBtnOutlineText: { color: COLORS.textMuted, fontSize: 12 },
  filterRow: { flexDirection: 'row', gap: 6, marginTop: 10, marginBottom: 10 },
  filterPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: COLORS.bg,
  },
  filterPillActive: { backgroundColor: COLORS.cardElevated },
  filterText: { color: COLORS.textMuted, fontSize: 11, fontWeight: '700' },
  filterTextActive: { color: COLORS.text },
  divBox: {
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  divRow: { color: COLORS.text, fontSize: 12, marginTop: 2 },
  newsItem: {
    borderTopWidth: 1,
    borderTopColor: COLORS.border,
    paddingVertical: 10,
  },
  newsCat: { color: COLORS.primary, fontSize: 10, fontWeight: '800' },
  newsDate: { color: COLORS.textMuted, fontSize: 11 },
  newsTitle: { color: COLORS.text, fontSize: 14, fontWeight: '600', marginTop: 3 },
  newsSource: { color: COLORS.accent, fontSize: 11, marginTop: 3 },
});
