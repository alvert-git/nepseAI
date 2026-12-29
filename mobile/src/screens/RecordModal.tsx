import React, { useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '../api/client';
import { COLORS } from '../theme';
import { formatRs, todayInNepal } from '../utils/format';

interface Props {
  mode: 'SALE' | 'DIVIDEND';
  symbol: string;
  maxUnits: number;
  price: number;
  suggestedUnits?: number | null;
  onClose: () => void;
  onSaved: () => void;
}

/** Records a sale or a cash dividend for one share. Mount it only while it is open. */
export function RecordModal({ mode, symbol, maxUnits, price, suggestedUnits, onClose, onSaved }: Props) {
  const isSale = mode === 'SALE';
  const [units, setUnits] = useState(String(suggestedUnits ?? maxUnits));
  const [sellPrice, setSellPrice] = useState(String(price));
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(todayInNepal());
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const cash = amount.trim() ? Number(amount) : null;
    if (cash !== null && !(cash > 0)) {
      Alert.alert('Check the amount', 'Enter the amount as a positive number.');
      return;
    }
    if (isSale) {
      const n = Number(units);
      if (!Number.isInteger(n) || n <= 0 || n > maxUnits) {
        Alert.alert('Check the units', `Enter a whole number from 1 to ${maxUnits}.`);
        return;
      }
      if (!(Number(sellPrice) > 0)) {
        Alert.alert('Check the price', 'Enter the price you sold at.');
        return;
      }
    } else if (cash === null) {
      Alert.alert('Check the amount', 'Enter the cash you received.');
      return;
    }

    setSaving(true);
    try {
      if (isSale) {
        const { sale } = await api.addSale({
          symbol,
          units: Number(units),
          sellPrice: Number(sellPrice),
          soldAt: date.trim(),
          netReceived: cash,
        });
        Alert.alert(
          'Sale saved',
          `${sale.netProfit >= 0 ? 'Profit' : 'Loss'} after fees and tax: ${formatRs(Math.abs(sale.netProfit))}`,
        );
      } else {
        await api.addDividend({ symbol, amount: cash!, receivedAt: date.trim() });
      }
      onSaved();
    } catch (err) {
      setSaving(false);
      Alert.alert('Could not save', (err as Error).message);
    }
  };

  const field = (label: string, value: string, onChange: (t: string) => void, placeholder = '') => (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={styles.input}
        value={value}
        onChangeText={onChange}
        keyboardType="decimal-pad"
        placeholder={placeholder}
        placeholderTextColor={COLORS.textMuted}
      />
    </View>
  );

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <ScrollView style={styles.sheet} keyboardShouldPersistTaps="handled">
          <View style={styles.header}>
            <Text style={styles.title}>
              {isSale ? 'Record sale' : 'Record cash dividend'}: {symbol}
            </Text>
            <TouchableOpacity onPress={onClose}>
              <Text style={styles.cancel}>Cancel</Text>
            </TouchableOpacity>
          </View>

          {isSale ? (
            <>
              {field(`Units sold (you have ${maxUnits})`, units, setUnits)}
              {field('Price per share (Rs.)', sellPrice, setSellPrice)}
              {field('Amount received from broker (optional)', amount, setAmount, 'Leave empty to estimate')}
            </>
          ) : (
            field('Cash received (Rs.)', amount, setAmount, 'Amount paid into your bank')
          )}
          <Text style={styles.label}>Date (YYYY-MM-DD)</Text>
          <TextInput style={styles.input} value={date} onChangeText={setDate} />

          {isSale ? (
            <Text style={styles.note}>
              This only records a sale you already made with your broker. Oldest shares are counted as sold first.
            </Text>
          ) : null}

          <TouchableOpacity style={styles.save} onPress={save} disabled={saving}>
            {saving ? <ActivityIndicator color="#fff" /> : <Text style={styles.saveText}>Save</Text>}
          </TouchableOpacity>
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.68)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: COLORS.card,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    padding: 20,
    flexGrow: 0,
    maxHeight: '92%',
  },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 12 },
  title: { color: COLORS.text, fontSize: 18, fontWeight: '700', flex: 1 },
  cancel: { color: COLORS.textMuted, fontSize: 15, fontWeight: '600' },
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
  note: { color: COLORS.textMuted, fontSize: 12, lineHeight: 18, marginBottom: 12 },
  save: { backgroundColor: COLORS.primary, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginBottom: 40 },
  saveText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
