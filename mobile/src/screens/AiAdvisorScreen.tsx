import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api/client';
import { COLORS } from '../theme';
import type { MarketOverview, PortfolioAiStrategy } from '../types';
import { formatPct, formatRs } from '../utils/format';

export function AiAdvisorScreen() {
  const [strategy, setStrategy] = useState<PortfolioAiStrategy | null>(null);
  const [overview, setOverview] = useState<MarketOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [marketLoading, setMarketLoading] = useState(true);

  const loadOverview = useCallback(async () => {
    try {
      const mkt = await api.getMarketOverview(false);
      setOverview(mkt);
    } catch {
      // ignore
    } finally {
      setMarketLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadOverview();
    }, [loadOverview]),
  );

  const generatePlan = async () => {
    try {
      setLoading(true);
      const res = await api.analyzePortfolio();
      setStrategy(res);
    } catch (err) {
      Alert.alert('Gemini AI Error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.heroCard}>
        <Text style={styles.title}>Gemini AI Profit Maximizer</Text>
        <Text style={styles.subtitle}>
          Analyzes your full NEPSE portfolio, holding-period CGT, and live NEPSE movers to suggest what to sell and what to buy next.
        </Text>
        <TouchableOpacity
          style={styles.ctaBtn}
          onPress={generatePlan}
          disabled={loading}
        >
          {loading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.ctaText}>
              {strategy ? 'Refresh Buy & Sell Plan' : 'Generate Buy & Sell Plan'}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {strategy ? (
        <View>
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <Text style={styles.sectionTitle}>Portfolio Strategy</Text>
              <Text style={styles.moodBadge}>{strategy.marketMood}</Text>
            </View>
            <Text style={styles.bodyText}>{strategy.summary}</Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>What to Sell / Trim</Text>
            {strategy.sellCandidates.length === 0 ? (
              <Text style={styles.muted}>No immediate sell candidates identified.</Text>
            ) : (
              strategy.sellCandidates.map((item, i) => (
                <View key={i} style={styles.ideaBox}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.ideaSymbol}>{item.symbol}</Text>
                    <Text style={styles.sellAction}>{item.action}</Text>
                  </View>
                  <Text style={styles.ideaPrice}>Suggested: {item.suggestedPrice}</Text>
                  <Text style={styles.ideaReason}>{item.reason}</Text>
                </View>
              ))
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>What to Buy / Watch on NEPSE</Text>
            {strategy.buyIdeas.map((idea, i) => (
              <View key={i} style={styles.ideaBox}>
                <Text style={[styles.ideaSymbol, { color: COLORS.primary }]}>
                  {idea.symbolOrSector}
                </Text>
                <Text style={styles.ideaReason}>{idea.thesis}</Text>
                <Text style={styles.entryText}>Entry: {idea.entryApproach}</Text>
              </View>
            ))}
          </View>

          <View style={styles.card}>
            <Text style={styles.sectionTitle}>Tax &amp; Risk Optimization</Text>
            {strategy.taxAndRiskTips.map((tip, i) => (
              <Text key={i} style={styles.bullet}>
                • {tip}
              </Text>
            ))}
            <Text style={styles.disclaimer}>
              Model: {strategy.modelUsed} • {strategy.disclaimer}
            </Text>
          </View>
        </View>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Live NEPSE Top Movers</Text>
        {marketLoading ? (
          <ActivityIndicator color={COLORS.primary} style={{ marginTop: 12 }} />
        ) : overview ? (
          <View style={{ marginTop: 10 }}>
            <Text style={styles.subGroup}>Top Gainers</Text>
            {overview.topGainers.slice(0, 5).map((q) => (
              <View key={q.symbol} style={styles.moverRow}>
                <Text style={styles.moverSym}>{q.symbol}</Text>
                <Text style={styles.moverPrice}>{formatRs(q.ltp)}</Text>
                <Text style={{ color: COLORS.primary, fontWeight: '700' }}>
                  {formatPct(q.percentChange)}
                </Text>
              </View>
            ))}

            <Text style={[styles.subGroup, { marginTop: 14 }]}>Top Losers</Text>
            {overview.topLosers.slice(0, 5).map((q) => (
              <View key={q.symbol} style={styles.moverRow}>
                <Text style={styles.moverSym}>{q.symbol}</Text>
                <Text style={styles.moverPrice}>{formatRs(q.ltp)}</Text>
                <Text style={{ color: COLORS.danger, fontWeight: '700' }}>
                  {formatPct(q.percentChange)}
                </Text>
              </View>
            ))}
          </View>
        ) : (
          <Text style={styles.muted}>Connect to server to view live movers.</Text>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 16, paddingBottom: 36 },
  heroCard: {
    backgroundColor: COLORS.cardElevated,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
  },
  title: { color: COLORS.text, fontSize: 20, fontWeight: '800' },
  subtitle: { color: COLORS.textMuted, fontSize: 13, lineHeight: 19, marginTop: 6 },
  ctaBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
    marginTop: 14,
  },
  ctaText: { color: '#fff', fontWeight: '700', fontSize: 15 },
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
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '700', marginBottom: 8 },
  moodBadge: {
    color: COLORS.accent,
    backgroundColor: COLORS.accentBg,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    fontSize: 12,
    fontWeight: '700',
  },
  bodyText: { color: COLORS.text, fontSize: 13, lineHeight: 20 },
  muted: { color: COLORS.textMuted, fontSize: 13 },
  ideaBox: {
    backgroundColor: COLORS.bg,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginTop: 8,
  },
  ideaSymbol: { color: COLORS.gold, fontSize: 15, fontWeight: '800' },
  sellAction: { color: COLORS.danger, fontSize: 12, fontWeight: '700' },
  ideaPrice: { color: COLORS.accent, fontSize: 12, fontWeight: '600', marginTop: 3 },
  ideaReason: { color: COLORS.text, fontSize: 13, lineHeight: 18, marginTop: 4 },
  entryText: { color: COLORS.textMuted, fontSize: 12, marginTop: 4 },
  bullet: { color: COLORS.text, fontSize: 13, lineHeight: 19, marginBottom: 4 },
  disclaimer: { color: COLORS.textMuted, fontSize: 11, marginTop: 10 },
  subGroup: { color: COLORS.textMuted, fontSize: 12, fontWeight: '700', marginBottom: 6 },
  moverRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 7,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  moverSym: { color: COLORS.text, fontWeight: '700', flex: 1 },
  moverPrice: { color: COLORS.textMuted, flex: 1, textAlign: 'right', marginRight: 16 },
});
