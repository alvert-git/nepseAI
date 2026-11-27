import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Modal,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '../api/client';
import { COLORS } from '../theme';
import type { NepseQuote } from '../types';

interface Props {
  visible: boolean;
  onClose: () => void;
  onSaved: () => void;
}

export function AddShareModal({ visible, onClose, onSaved }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<NepseQuote[]>([]);
  const [selected, setSelected] = useState<NepseQuote | null>(null);
  const [symbol, setSymbol] = useState('');
  const [units, setUnits] = useState('');
  const [buyPrice, setBuyPrice] = useState('');
  const [targetSellPrice, setTargetSellPrice] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [notes, setNotes] = useState('');
  const [alertEnabled, setAlertEnabled] = useState(true);
  const [searching, setSearching] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!visible) return;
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
  }, [query, visible]);

  const pickSecurity = (item: NepseQuote) => {
    setSelected(item);
    setSymbol(item.symbol);
    setQuery(item.symbol);
    if (!buyPrice && item.ltp > 0) setBuyPrice(String(item.ltp));
    if (!targetSellPrice && item.ltp > 0) {
      setTargetSellPrice(String(Math.round(item.ltp * 1.15)));
    }
  };

  const resetAndClose = () => {
    setSelected(null);
    setSymbol('');
    setQuery('');
    setUnits('');
    setBuyPrice('');
    setTargetSellPrice('');
    setNotes('');
    onClose();
  };

  const handleSave = async () => {
    const cleanSym = (selected?.symbol || symbol || query).trim().toUpperCase();
    const numUnits = Number(units);
    const numBuy = Number(buyPrice);
    const numTarget = Number(targetSellPrice);

    if (!cleanSym || numUnits <= 0 || numBuy <= 0 || numTarget <= 0) {
      Alert.alert(
        'Missing Fields',
        'Please enter a valid NEPSE symbol, units, buying price, and target selling price.',
      );
      return;
    }

    try {
      setSaving(true);
      await api.addLot({
        symbol: cleanSym,
        companyName: selected?.companyName,
        sector: selected?.sector || undefined,
        units: Math.floor(numUnits),
        buyPrice: numBuy,
        purchaseDate,
        targetSellPrice: numTarget,
        notes: notes.trim() || null,
        alertEnabled,
      });
      onSaved();
      resetAndClose();
    } catch (err) {
      Alert.alert('Save Failed', (err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <Text style={styles.title}>Add NEPSE Share Lot</Text>
            <TouchableOpacity onPress={resetAndClose}>
              <Text style={styles.closeText}>Cancel</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.label}>Search Symbol (e.g. NABIL, NTC, SHIVM)</Text>
          <TextInput
            style={styles.input}
            value={query}
            onChangeText={(t) => {
              setQuery(t);
              setSymbol(t.toUpperCase());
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
              <FlatList
                data={results.slice(0, 6)}
                keyExtractor={(item) => item.symbol}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item }) => (
                  <TouchableOpacity
                    style={styles.dropItem}
                    onPress={() => pickSecurity(item)}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.dropSym}>{item.symbol}</Text>
                      <Text style={styles.dropName} numberOfLines={1}>
                        {item.companyName}
                      </Text>
                    </View>
                    <Text style={styles.dropPrice}>Rs. {item.ltp}</Text>
                  </TouchableOpacity>
                )}
              />
            </View>
          ) : null}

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
              <Text style={styles.label}>Buy Price (Rs.)</Text>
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
              <Text style={styles.saveBtnText}>Save Holding</Text>
            )}
          </TouchableOpacity>
        </View>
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
    maxHeight: 170,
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
  },
  saveBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
