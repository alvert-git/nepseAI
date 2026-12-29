import React from 'react';
import { ActivityIndicator, Linking, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS } from '../theme';
import type { HoldingAction, ShareAdvice } from '../types';
import { formatRs, formatShortDate } from '../utils/format';

export const ACTION_LABEL: Record<HoldingAction, string> = {
  SELL_NOW: 'SELL NOW',
  SELL_PART: 'SELL PART',
  HOLD: 'HOLD',
  REVIEW: 'REVIEW',
};

export const ACTION_COLOR: Record<HoldingAction, string> = {
  SELL_NOW: COLORS.danger,
  SELL_PART: COLORS.gold,
  HOLD: COLORS.primary,
  REVIEW: COLORS.accent,
};

const IMPACT_COLOR = { GOOD: COLORS.primary, BAD: COLORS.danger, NEUTRAL: COLORS.textMuted };

interface Props {
  advice: ShareAdvice | null;
  error: string | null;
  loading: boolean;
  onRefresh: () => void;
}

export function AdviceCard({ advice, error, loading, onRefresh }: Props) {
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <Text style={styles.title}>Sell or Hold</Text>
        {loading ? (
          <ActivityIndicator color={COLORS.primary} size="small" />
        ) : (
          <TouchableOpacity onPress={onRefresh}>
            <Text style={styles.link}>Check again</Text>
          </TouchableOpacity>
        )}
      </View>

      {!advice ? (
        <Text style={styles.muted}>
          {error ?? 'Checking price trend, company results and news. This can take up to 30 seconds.'}
        </Text>
      ) : (
        <>
          <View style={[styles.row, { marginTop: 12 }]}>
            <View style={[styles.badge, { backgroundColor: `${ACTION_COLOR[advice.action]}22` }]}>
              <Text style={[styles.badgeText, { color: ACTION_COLOR[advice.action] }]}>
                {ACTION_LABEL[advice.action]}
              </Text>
            </View>
            <Text style={styles.muted}>Confidence: {advice.confidence.toLowerCase()}</Text>
          </View>
          <Text style={styles.headline}>{advice.headline}</Text>
          {advice.action === 'SELL_PART' && advice.suggestedUnits ? (
            <Text style={styles.body}>Suggested: about {advice.suggestedUnits} units</Text>
          ) : null}
          {error ? <Text style={styles.problem}>{error}</Text> : null}

          <Points title="Reasons to sell" items={advice.reasonsToSell} color={COLORS.danger} />
          <Points title="Reasons to hold" items={advice.reasonsToHold} color={COLORS.primary} />
          <Points title="Also note" items={advice.notes} color={COLORS.textMuted} />
          <Points title="What would change this" items={advice.whatWouldChange} color={COLORS.accent} />

          <NewsAndFigures advice={advice} />

          <Text style={styles.footer}>
            {advice.signal ? `Price trend as of ${formatShortDate(advice.signal.asOf)}. ` : ''}
            Fixed rules decide the verdict; AI only reads the news. In our one-year test, price signals were weak
            on their own, so use this as guidance, not financial advice.
          </Text>
        </>
      )}
    </View>
  );
}

export function NewsAndFigures({
  advice,
}: {
  advice: Pick<ShareAdvice, 'news' | 'newsProblem' | 'fundamentals'>;
}) {
  const { news, newsProblem, fundamentals } = advice;
  return (
    <>
      <Text style={styles.section}>News</Text>
      {newsProblem ? <Text style={styles.problem}>{newsProblem}</Text> : null}
      {news ? <Text style={styles.body}>{news.summary}</Text> : null}
      {news?.items
        .filter((i) => i.impact !== 'NEUTRAL')
        .map((item) => (
          <TouchableOpacity key={item.url} style={styles.news} onPress={() => Linking.openURL(item.url)}>
            <Text style={[styles.impact, { color: IMPACT_COLOR[item.impact] }]}>
              {item.impact} • {formatShortDate(item.publishedAt)}
            </Text>
            <Text style={styles.newsTitle}>{item.title}</Text>
            <Text style={styles.muted}>{item.why}</Text>
          </TouchableOpacity>
        ))}

      {fundamentals ? (
        <>
          <Text style={styles.section}>Company figures</Text>
          <Text style={styles.body}>
            EPS {fundamentals.eps ?? '--'} • P/E {fundamentals.peRatio ?? '--'} • Book value{' '}
            {formatRs(fundamentals.bookValue)}
          </Text>
        </>
      ) : null}
    </>
  );
}

export function Points({ title, items, color }: { title: string; items: string[]; color: string }) {
  if (!items.length) return null;
  return (
    <>
      <Text style={[styles.section, { color }]}>{title}</Text>
      {items.map((item) => (
        <Text key={item} style={styles.body}>
          • {item}
        </Text>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 14,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  title: { color: COLORS.text, fontSize: 16, fontWeight: '700' },
  link: { color: COLORS.accent, fontWeight: '700', fontSize: 13 },
  muted: { color: COLORS.textMuted, fontSize: 12, lineHeight: 18, marginTop: 2 },
  badge: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 8 },
  badgeText: { fontWeight: '800', fontSize: 15 },
  headline: { color: COLORS.text, fontSize: 15, fontWeight: '700', marginTop: 10, lineHeight: 21 },
  section: { color: COLORS.textMuted, fontSize: 12, fontWeight: '700', marginTop: 12, marginBottom: 4 },
  body: { color: COLORS.text, fontSize: 13, lineHeight: 19 },
  problem: { color: COLORS.gold, fontSize: 13, lineHeight: 19 },
  news: { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: COLORS.border },
  impact: { fontSize: 11, fontWeight: '800' },
  newsTitle: { color: COLORS.text, fontSize: 13, fontWeight: '600', marginTop: 2 },
  footer: { color: COLORS.textMuted, fontSize: 11, lineHeight: 16, marginTop: 14 },
});
