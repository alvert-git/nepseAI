import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '../api/client';
import { COLORS } from '../theme';
import type { AcquisitionType, HoldingLotItem, NepseQuote } from '../types';
import { todayInNepal } from '../utils/format';

const TYPES: { value: AcquisitionType; label: string }[] = [
  { value: 'MARKET', label: 'Bought' },
  { value: 'IPO', label: 'IPO' },
  { value: 'RIGHT', label: 'Right share' },
  { value: 'BONUS', label: 'Bonus' },
];

interface Props {
  /** Lot to change; leave out to add a new one. */
  lot?: HoldingLotItem;
  /** Share to add, when it was already chosen elsewhere. */
  quote?: NepseQuote;
  suggestedTarget?: number;
  suggestedStop?: number;
  onClose: () => void;
  onSaved: () => void;
}

const priceText = (n?: number | null) => (n ? String(n) : '');

/** Adds or edits shares. Mount it only while it is open. */
export function AddShareModal({ lot, quote, suggestedTarget, suggestedStop, onClose, onSaved }: Props) {
  const [query, setQuery] = useState(lot?.symbol ?? quote?.symbol ?? '');
  const [results, setResults] = useState<NepseQuote[]>([]);
  const [selected, setSelected] = useState<NepseQuote | null>(quote ?? null);
  const [units, setUnits] = useState(lot ? String(lot.units) : '');
  const [buyPrice, setBuyPrice] = useState(priceText(lot?.buyPrice ?? quote?.ltp));
  const [targetSellPrice, setTargetSellPrice] = useState(priceText(lot?.targetSellPrice ?? suggestedTarget));
  const [stopLossPrice, setStopLossPrice] = useState(priceText(lot ? lot.stopLossPrice : suggestedStop));
  const [acquisitionType, setAcquisitionType] = useState<AcquisitionType>(lot?.acquisitionType ?? 'MARKET');
  const [purchaseDate, setPurchaseDate] = useState(lot ? lot.purchaseDate.slice(0, 10) : todayInNepal());
  const [notes, setNotes] = useState(lot?.notes ?? '');
  const [alertEnabled, setAlertEnabled] = useState(lot?.alertEnabled ?? true);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (lot || selected) return;
    const timer = setTimeout(async () => {
      try {
        setSearching(true);
        const res = await api.searchSecurities(query);
        setResults(res.items);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, lot, selected]);

  const pickSecurity = (item: NepseQuote) => {
    setSelected(item);
    setQuery(item.symbol);
    if (acquisitionType === 'MARKET' && !buyPrice && item.ltp > 0) setBuyPrice(String(item.ltp));
    if (!targetSellPrice && item.ltp > 0) {
      setTargetSellPrice(String(Math.round(item.ltp * 1.15)));
    }
  };

  const pickType = (type: AcquisitionType) => {
    setAcquisitionType(type);
    // IPO, right and bonus shares normally have a face value of Rs. 100.
    if (type !== 'MARKET') setBuyPrice('100');
    else if (acquisitionType !== 'MARKET') setBuyPrice(selected ? String(selected.ltp) : '');
  };

  const handleSave = async () => {
    const cleanSym = (selected?.symbol || query).trim().toUpperCase();
    const numUnits = Number(units);
    const numBuy = Number(buyPrice);
    const numTarget = Number(targetSellPrice);

    if (!cleanSym || !Number.isInteger(numUnits) || numUnits <= 0 || !(numBuy > 0) || !(numTarget > 0)) {
      Alert.alert(
        'Missing Fields',
        'Please enter a share, whole units, buying price and target selling price.',
      );
      return;
    }

    const stop = stopLossPrice.trim() ? Number(stopLossPrice) : null;
    if (stop !== null && !(stop > 0 && stop < numTarget)) {
      Alert.alert('Check the stop-loss', 'It must be below your target price. Leave it empty for none.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate) || Number.isNaN(Date.parse(purchaseDate))) {
      Alert.alert('Check the date', 'Enter the date as YYYY-MM-DD.');
      return;
    }

    try {
      setSaving(true);
      const details = {
        units: numUnits,
        buyPrice: numBuy,
        acquisitionType,
        purchaseDate,
        targetSellPrice: numTarget,
        stopLossPrice: stop,
        notes: notes.trim() || null,
        alertEnabled,
      };
      if (lot) await api.updateLot(lot.id, details);
      else {
        await api.addLot({
          symbol: cleanSym,
          companyName: selected?.companyName,
          sector: selected?.sector || undefined,
          ...details,
        });
      }
      onSaved();
    } catch (err) {
      Alert.alert('Save Failed', (err as Error).message);
      setSaving(false);
    }
  };

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <ScrollView style={styles.sheet} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <Text style={styles.title}>{lot ? `Edit ${lot.symbol}` : 'Add share'}</Text>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.closeText}>Cancel</Text>
            </TouchableOpacity>
          </View>

          {lot ? null : (
            <>
              <Text style={styles.label}>Search Symbol (e.g. NABIL, NTC, SHIVM)</Text>
              <TextInput
                style={styles.input}
                value={query}
                onChangeText={(t) => {
                  setQuery(t);
                  setSelected(null);
                }}
                placeholder="Search live NEPSE stocks..."
                placeholderTextColor={COLORS.textMuted}
                autoCapitalize="characters"
              />

              {!selected && results.length > 0 ? (
                <View style={styles.dropdown}>
                  {searching ? (
                    <ActivityIndicator color={COLORS.primary} style={{ padding: 10 }} />
                  ) : null}
                  {results.slice(0, 6).map((item) => (
                    <TouchableOpacity key={item.symbol} style={styles.dropItem} onPress={() => pickSecurity(item)}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.dropSym}>{item.symbol}</Text>
                        <Text style={styles.dropName} numberOfLines={1}>
                          {item.companyName}
                        </Text>
                      </View>
                      <Text style={styles.dropPrice}>Rs. {item.ltp}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </>
          )}

          <Text style={styles.label}>How did you get them?</Text>
          <View style={styles.typeRow}>
            {TYPES.map((t) => (
              <TouchableOpacity
                key={t.value}
                style={[styles.typePill, acquisitionType === t.value && styles.typePillActive]}
                onPress={() => pickType(t.value)}
              >
                <Text style={[styles.typeText, acquisitionType === t.value && { color: '#fff' }]}>{t.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Units (Kitta)</Text>
              <TextInput
                style={styles.input}
                value={units}
                onChangeText={setUnits}
                keyboardType="number-pad"
                placeholder="100"
                placeholderTextColor={COLORS.textMuted}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>
                {acquisitionType === 'BONUS' ? 'Face value (Rs.)' : 'Buy Price (Rs.)'}
              </Text>
              <TextInput
                style={styles.input}
                value={buyPrice}
                onChangeText={setBuyPrice}
                keyboardType="decimal-pad"
                placeholder="500"
                placeholderTextColor={COLORS.textMuted}
              />
            </View>
          </View>

          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Target Sell Price (Rs.)</Text>
              <TextInput
                style={styles.input}
                value={targetSellPrice}
                onChangeText={setTargetSellPrice}
                keyboardType="decimal-pad"
                placeholder="620"
                placeholderTextColor={COLORS.textMuted}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.label}>Buy Date (YYYY-MM-DD)</Text>
              <TextInput
                style={styles.input}
                value={purchaseDate}
                onChangeText={setPurchaseDate}
                placeholder="2026-01-15"
                placeholderTextColor={COLORS.textMuted}
              />
            </View>
          </View>

          <Text style={styles.label}>Stop-loss price (optional)</Text>
          <TextInput
            style={styles.input}
            value={stopLossPrice}
            onChangeText={setStopLossPrice}
            keyboardType="decimal-pad"
            placeholder="Your limit if the price falls"
            placeholderTextColor={COLORS.textMuted}
          />

          <Text style={styles.label}>Notes (optional)</Text>
          <TextInput
            style={styles.input}
            value={notes}
            onChangeText={setNotes}
            placeholder="e.g. Q2 dividend play"
            placeholderTextColor={COLORS.textMuted}
          />

          <View style={styles.switchRow}>
            <Text style={styles.switchLabel}>Push alert when LTP exceeds target</Text>
            <Switch
              value={alertEnabled}
              onValueChange={setAlertEnabled}
              trackColor={{ false: COLORS.border, true: COLORS.primaryDark }}
              thumbColor={alertEnabled ? COLORS.primary : COLORS.textMuted}
            />
          </View>

          <TouchableOpacity
            style={styles.saveBtn}
            onPress={handleSave}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.saveBtnText}>{lot ? 'Save changes' : 'Save share'}</Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.68)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    borderTopWidth: 1,
    borderColor: COLORS.border,
    flexGrow: 0,
    maxHeight: '92%',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 14,
  },
  title: { color: COLORS.text, fontSize: 19, fontWeight: '700' },
  closeText: { color: COLORS.textMuted, fontSize: 15, fontWeight: '600' },
  label: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600', marginBottom: 4 },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.text,
    marginBottom: 12,
    fontSize: 15,
  },
  dropdown: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    marginBottom: 12,
  },
  dropItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  dropSym: { color: COLORS.primary, fontWeight: '800', fontSize: 14 },
  dropName: { color: COLORS.textMuted, fontSize: 12 },
  dropPrice: { color: COLORS.text, fontWeight: '700', fontSize: 14 },
  row: { flexDirection: 'row', gap: 10 },
  typeRow: { flexDirection: 'row', gap: 6, marginBottom: 12 },
  typePill: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    alignItems: 'center',
  },
  typePillActive: { backgroundColor: COLORS.primaryDark, borderColor: COLORS.primary },
  typeText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '700' },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  switchLabel: { color: COLORS.text, fontSize: 14 },
  saveBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 40,
  },
  saveBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
