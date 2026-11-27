import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme';

const GEMINI_MODELS = ['gemini-3.8-flash', 'gemini-2.5-flash', 'gemini-3.5-flash-lite'];

export function SettingsScreen() {
  const { serverUrl, updateServerUrl, logout, refreshUser } = useAuth();
  const [urlInput, setUrlInput] = useState(serverUrl);
  const [geminiKey, setGeminiKey] = useState('');
  const [maskedKey, setMaskedKey] = useState<string | null>(null);
  const [hasFallback, setHasFallback] = useState(false);
  const [geminiModel, setGeminiModel] = useState('gemini-3.8-flash');
  const [shortCgt, setShortCgt] = useState('5');
  const [longCgt, setLongCgt] = useState('3.75');
  const [dpCharge, setDpCharge] = useState('25');
  const [isInstitutional, setIsInstitutional] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const s = await api.getSettings();
        setMaskedKey(s.maskedGeminiKey);
        setHasFallback(s.hasServerFallbackGeminiKey);
        setGeminiModel(s.geminiModel);
        setShortCgt(String(Number((s.shortTermCgtRate * 100).toFixed(2))));
        setLongCgt(String(Number((s.longTermCgtRate * 100).toFixed(2))));
        setDpCharge(String(s.dpCharge));
        setIsInstitutional(s.isInstitutional);
      } catch {
        // ignore
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const handleSave = async () => {
    try {
      setSaving(true);
      await updateServerUrl(urlInput);

      const payload: Parameters<typeof api.updateSettings>[0] = {
        geminiModel,
        shortTermCgtRate: (Number(shortCgt) || 5) / 100,
        longTermCgtRate: (Number(longCgt) || 3.75) / 100,
        dpCharge: Number(dpCharge) || 25,
        isInstitutional,
      };
      if (geminiKey.trim().length > 0) {
        payload.geminiApiKey = geminiKey.trim();
      }
      if (newPin.trim().length >= 4) {
        payload.pin = newPin.trim();
      }

      await api.updateSettings(payload);
      await refreshUser();
      setGeminiKey('');
      setNewPin('');
      const refreshed = await api.getSettings();
      setMaskedKey(refreshed.maskedGeminiKey);
      Alert.alert('Saved', 'Settings updated successfully.');
    } catch (err) {
      Alert.alert('Save Failed', (err as Error).message);
    } finally {
      setSaving(false);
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
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Backend Server</Text>
        <Text style={styles.label}>Node.js Server URL</Text>
        <TextInput
          style={styles.input}
          value={urlInput}
          onChangeText={setUrlInput}
          autoCapitalize="none"
          autoCorrect={false}
          placeholder="http://10.0.2.2:4000"
          placeholderTextColor={COLORS.textMuted}
        />
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Free Google Gemini AI</Text>
        <Text style={styles.hint}>
          {maskedKey
            ? `Saved Key: ${maskedKey}`
            : hasFallback
              ? 'Using server .env Gemini key (you can override with your own free Google AI Studio key below).'
              : 'Enter your free API key from aistudio.google.com to enable AI Buy/Sell advice.'}
        </Text>
        <TextInput
          style={styles.input}
          value={geminiKey}
          onChangeText={setGeminiKey}
          placeholder="AIza... (leave blank to keep current)"
          placeholderTextColor={COLORS.textMuted}
          secureTextEntry
          autoCapitalize="none"
        />

        <Text style={styles.label}>Gemini Model</Text>
        <View style={styles.pillRow}>
          {GEMINI_MODELS.map((m) => (
            <TouchableOpacity
              key={m}
              style={[styles.pill, geminiModel === m && styles.pillActive]}
              onPress={() => setGeminiModel(m)}
            >
              <Text
                style={[styles.pillText, geminiModel === m && styles.pillTextActive]}
              >
                {m}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>NEPSE Tax &amp; Fee Rules</Text>
        <View style={styles.presetRow}>
          <TouchableOpacity
            style={styles.presetBtn}
            onPress={() => {
              setShortCgt('5');
              setLongCgt('3.75');
              setIsInstitutional(false);
            }}
          >
            <Text style={styles.presetText}>FY 83/84 (5% / 3.75%)</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.presetBtn}
            onPress={() => {
              setShortCgt('7.5');
              setLongCgt('5');
              setIsInstitutional(false);
            }}
          >
            <Text style={styles.presetText}>Classic (7.5% / 5%)</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Short-Term CGT %</Text>
            <TextInput
              style={styles.input}
              value={shortCgt}
              onChangeText={setShortCgt}
              keyboardType="decimal-pad"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.label}>Long-Term CGT % (&gt;365d)</Text>
            <TextInput
              style={styles.input}
              value={longCgt}
              onChangeText={setLongCgt}
              keyboardType="decimal-pad"
            />
          </View>
        </View>

        <Text style={styles.label}>DP Charge (Rs. per sell scrip)</Text>
        <TextInput
          style={styles.input}
          value={dpCharge}
          onChangeText={setDpCharge}
          keyboardType="decimal-pad"
        />

        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Institutional Investor (10% CGT)</Text>
          <Switch
            value={isInstitutional}
            onValueChange={setIsInstitutional}
            trackColor={{ false: COLORS.border, true: COLORS.primaryDark }}
          />
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.sectionTitle}>Quick PIN (Optional)</Text>
        <TextInput
          style={styles.input}
          value={newPin}
          onChangeText={setNewPin}
          placeholder="Set 4+ digit quick-unlock PIN"
          placeholderTextColor={COLORS.textMuted}
          keyboardType="number-pad"
          secureTextEntry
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
          <Text style={styles.saveText}>Save All Settings</Text>
        )}
      </TouchableOpacity>

      <TouchableOpacity style={styles.logoutBtn} onPress={logout}>
        <Text style={styles.logoutText}>Sign Out</Text>
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  content: { padding: 16, paddingBottom: 40 },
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
  sectionTitle: { color: COLORS.text, fontSize: 16, fontWeight: '700', marginBottom: 10 },
  label: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600', marginBottom: 4 },
  hint: { color: COLORS.textMuted, fontSize: 12, marginBottom: 8, lineHeight: 17 },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: COLORS.text,
    marginBottom: 10,
    fontSize: 14,
  },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  pill: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  pillActive: { borderColor: COLORS.primary, backgroundColor: COLORS.successBg },
  pillText: { color: COLORS.textMuted, fontSize: 12, fontWeight: '600' },
  pillTextActive: { color: COLORS.primary },
  presetRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  presetBtn: {
    flex: 1,
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
  },
  presetText: { color: COLORS.accent, fontSize: 12, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 10 },
  switchRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  switchLabel: { color: COLORS.text, fontSize: 14 },
  saveBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 12,
  },
  saveText: { color: '#fff', fontWeight: '700', fontSize: 16 },
  logoutBtn: {
    borderWidth: 1,
    borderColor: COLORS.danger,
    borderRadius: 12,
    paddingVertical: 13,
    alignItems: 'center',
  },
  logoutText: { color: COLORS.danger, fontWeight: '700', fontSize: 15 },
});
