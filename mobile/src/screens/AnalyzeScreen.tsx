import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Keyboard,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '../api/client';
import { COLORS } from '../theme';
import type { BuyAction, BuyAdvice, NepseQuote } from '../types';
import { formatPct, formatRs, formatShortDate } from '../utils/format';
import { AddShareModal } from './AddShareModal';
import { NewsAndFigures, Points } from './AdviceCard';

const LABEL: Record<BuyAction, string> = { BUY: 'GOOD TO BUY', WAIT: 'WAIT', AVOID: 'AVOID' };
const COLOR: Record<BuyAction, string> = { BUY: COLORS.primary, WAIT: COLORS.gold, AVOID: COLORS.danger };

/** Search any NEPSE share and see whether now is a reasonable time to buy it. */
export function AnalyzeScreen() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<NepseQuote[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [advice, setAdvice] = useState<BuyAdvice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const latest = useRef('');

  useEffect(() => {
    if (selected || !query.trim()) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const { items } = await api.searchSecurities(query);
        if (!active) return;
        setResults(items.slice(0, 12));
        setError(items.length ? null : 'No share found with that name or symbol.');
      } catch (err) {
        if (active) setError((err as Error).message);
      }
    }, 300);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query, selected]);

  const analyze = async (symbol: string) => {
    Keyboard.dismiss();
    latest.current = symbol;
    setSelected(symbol);
    setQuery(symbol);
    setResults([]);
    setError(null);
    setAdvice((old) => (old?.symbol === symbol ? old : null));
    setLoading(true);
    try {
      const res = await api.getBuyAdvice(symbol);
      if (latest.current === symbol) setAdvice(res);
    } catch (err) {
      if (latest.current === symbol) setError((err as Error).message);
    } finally {
      if (latest.current === symbol) setLoading(false);
    }
  };

  const changeQuery = (text: string) => {
    latest.current = '';
    setQuery(text);
    setSelected(null);
    setAdvice(null);
    setLoading(false);
    setError(null);
    if (!text.trim()) setResults([]);
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <TextInput
        style={styles.input}
        value={query}
        onChangeText={changeQuery}
        placeholder="Search a share, e.g. NABIL"
        placeholderTextColor={COLORS.textMuted}
        autoCapitalize="characters"
        autoCorrect={false}
      />

      {results.map((item) => (
        <TouchableOpacity key={item.symbol} style={styles.result} onPress={() => analyze(item.symbol)}>
          <View style={{ flex: 1 }}>
            <Text style={styles.resultSymbol}>{item.symbol}</Text>
            <Text style={styles.muted} numberOfLines={1}>
              {item.companyName}
            </Text>
          </View>
          <Text style={styles.resultPrice}>{formatRs(item.ltp)}</Text>
        </TouchableOpacity>
      ))}

      {error ? <Text style={styles.problem}>{error}</Text> : null}
      {loading && !advice ? (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.muted}>Checking {selected}: price trend, company results and news.</Text>
          <Text style={styles.muted}>This can take up to 30 seconds.</Text>
        </View>
      ) : null}
      {!query && !advice ? (
        <Text style={styles.muted}>
          Search for any NEPSE share to see whether now is a good time to buy, a suggested buying price and the main
          risks.
        </Text>
      ) : null}

      {advice ? (
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.symbol}>{advice.symbol}</Text>
              <Text style={styles.muted}>{advice.companyName}</Text>
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.symbol}>{formatRs(advice.quote.ltp)}</Text>
              <Text
                style={{ color: advice.quote.percentChange >= 0 ? COLORS.primary : COLORS.danger, fontWeight: '700' }}
              >
                {formatPct(advice.quote.percentChange)}
              </Text>
            </View>
          </View>

          <View style={[styles.row, { marginTop: 14 }]}>
            <View style={[styles.badge, { backgroundColor: `${COLOR[advice.action]}22` }]}>
              <Text style={[styles.badgeText, { color: COLOR[advice.action] }]}>{LABEL[advice.action]}</Text>
            </View>
            <Text style={styles.muted}>Confidence: {advice.confidence.toLowerCase()}</Text>
          </View>
          <Text style={styles.headline}>{advice.headline}</Text>
          {advice.ownedUnits > 0 ? <Text style={styles.muted}>You already own {advice.ownedUnits} units.</Text> : null}

          {advice.plan ? (
            <View style={styles.plan}>
              <PlanRow label="Buying range" value={`${formatRs(advice.plan.buyLow)} – ${formatRs(advice.plan.buyHigh)}`} />
              <PlanRow
                label="Selling range"
                value={`${formatRs(advice.plan.sellLow)} – ${formatRs(advice.plan.sellHigh)}`}
              />
              <PlanRow label="Stop-loss" value={formatRs(advice.plan.stopLoss)} />
              <Text style={styles.muted}>
                From the buying price: possible gain about {advice.plan.possibleGainPct}%, possible loss about{' '}
                {advice.plan.possibleLossPct}% (before fees and tax). These are chart levels, not predictions.
              </Text>
            </View>
          ) : null}

          <Points title="Reasons to buy" items={advice.reasonsToBuy} color={COLORS.primary} />
          <Points title="Reasons not to buy" items={advice.reasonsNotToBuy} color={COLORS.danger} />
          <Points title="Also note" items={advice.notes} color={COLORS.textMuted} />
          <NewsAndFigures advice={advice} />

          {advice.dividends.length ? (
            <Points
              title="Past dividends"
              color={COLORS.textMuted}
              items={advice.dividends.map(
                (d) => `${d.fiscalYear}: bonus ${d.bonusSharePct ?? '0%'}, cash ${d.cashDividendPct ?? '0%'}`,
              )}
            />
          ) : null}

          <View style={styles.actions}>
            <TouchableOpacity style={styles.button} onPress={() => setAdding(true)}>
              <Text style={styles.buttonText}>I bought this</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.buttonOutline} disabled={loading} onPress={() => analyze(advice.symbol)}>
              <Text style={styles.buttonOutlineText}>{loading ? 'Checking...' : 'Check again'}</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.footer}>
            {advice.signal ? `Price trend as of ${formatShortDate(advice.signal.asOf)}. ` : ''}
            Fixed rules decide the verdict; AI reads the news. In our one-year test, buy signals beat the market
            slightly but still lost money on average, so use this as guidance, not financial advice.
          </Text>
        </View>
      ) : null}

      {adding && advice ? (
        <AddShareModal
          quote={advice.quote}
          suggestedTarget={advice.plan?.sellLow}
          suggestedStop={advice.plan?.stopLoss}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false);
            Alert.alert('Saved', `${advice.symbol} was added to your portfolio.`);
            analyze(advice.symbol);
          }}
        />
      ) : null}
    </ScrollView>
  );
}

function PlanRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={[styles.row, { marginBottom: 6 }]}>
      <Text style={styles.muted}>{label}</Text>
      <Text style={styles.planValue}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 16, paddingBottom: 36 },
  input: {
    backgroundColor: COLORS.card,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: COLORS.text,
    fontSize: 16,
    marginBottom: 12,
  },
  result: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  resultSymbol: { color: COLORS.primary, fontWeight: '800', fontSize: 15 },
  resultPrice: { color: COLORS.text, fontWeight: '700', fontSize: 14 },
  center: { alignItems: 'center', paddingVertical: 32, gap: 6 },
  card: { backgroundColor: COLORS.card, borderRadius: 16, padding: 16, borderWidth: 1, borderColor: COLORS.border },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  symbol: { color: COLORS.text, fontSize: 20, fontWeight: '800' },
  muted: { color: COLORS.textMuted, fontSize: 12, lineHeight: 18 },
  problem: { color: COLORS.gold, fontSize: 13, lineHeight: 19, marginVertical: 8 },
  badge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  badgeText: { fontWeight: '800', fontSize: 15 },
  headline: { color: COLORS.text, fontSize: 15, fontWeight: '700', marginTop: 10, lineHeight: 21 },
  plan: { backgroundColor: COLORS.bg, borderRadius: 12, padding: 12, marginTop: 12 },
  planValue: { color: COLORS.text, fontSize: 13, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  button: { flex: 1, backgroundColor: COLORS.primary, borderRadius: 10, paddingVertical: 12, alignItems: 'center' },
  buttonText: { color: '#fff', fontWeight: '700' },
  buttonOutline: {
    flex: 1,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
  },
  buttonOutlineText: { color: COLORS.text, fontWeight: '700' },
  footer: { color: COLORS.textMuted, fontSize: 11, lineHeight: 16, marginTop: 14 },
});
