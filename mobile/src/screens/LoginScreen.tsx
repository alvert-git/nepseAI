import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { COLORS } from '../theme';

type AuthMode = 'login' | 'register' | 'pin';

export function LoginScreen() {
  const { serverUrl, updateServerUrl, login, register, pinLogin } = useAuth();
  const [mode, setMode] = useState<AuthMode>('login');
  const [serverInput, setServerInput] = useState(serverUrl);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [serverOk, setServerOk] = useState<string | null>(null);

  useEffect(() => {
    setServerInput(serverUrl);
  }, [serverUrl]);

  const checkServer = async () => {
    try {
      setBusy(true);
      await updateServerUrl(serverInput);
      const h = await api.health(serverInput.trim().replace(/\/+$/, ''));
      setServerOk(
        h.ok
          ? `Connected (${h.nepseMarketHours ? 'NEPSE Open' : 'NEPSE Closed'})`
          : 'Unexpected server response',
      );
    } catch (err) {
      setServerOk(`Error: ${(err as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = async () => {
    try {
      setBusy(true);
      await updateServerUrl(serverInput);
      if (mode === 'login') {
        await login(email.trim(), password);
      } else if (mode === 'register') {
        await register(name.trim() || 'Investor', email.trim(), password);
      } else {
        await pinLogin(pin.trim(), email.trim() || undefined);
      }
    } catch (err) {
      Alert.alert('Authentication Failed', (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.root}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <Text style={styles.brand}>NepseAI</Text>
        <Text style={styles.subtitle}>
          Live NEPSE Portfolio, Tax-Accurate P&L, Target Alerts & Gemini AI Advisor
        </Text>

        <View style={styles.card}>
          <Text style={styles.sectionLabel}>Node.js Backend Server URL</Text>
          <View style={styles.serverRow}>
            <TextInput
              style={[styles.input, { flex: 1, marginBottom: 0 }]}
              value={serverInput}
              onChangeText={setServerInput}
              placeholder="http://10.0.2.2:4000"
              placeholderTextColor={COLORS.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <TouchableOpacity style={styles.testBtn} onPress={checkServer} disabled={busy}>
              <Text style={styles.testBtnText}>Test</Text>
            </TouchableOpacity>
          </View>
          {serverOk ? <Text style={styles.serverStatus}>{serverOk}</Text> : null}

          <View style={styles.tabs}>
            {(['login', 'register', 'pin'] as AuthMode[]).map((m) => (
              <TouchableOpacity
                key={m}
                style={[styles.tab, mode === m && styles.tabActive]}
                onPress={() => setMode(m)}
              >
                <Text style={[styles.tabText, mode === m && styles.tabTextActive]}>
                  {m === 'login' ? 'Sign In' : m === 'register' ? 'Sign Up' : 'Quick PIN'}
                </Text>
              </TouchableOpacity>
            ))}
          </View>

          {mode === 'register' ? (
            <TextInput
              style={styles.input}
              value={name}
              onChangeText={setName}
              placeholder="Your Name"
              placeholderTextColor={COLORS.textMuted}
            />
          ) : null}

          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder={
              mode === 'pin' ? 'Email (leave blank for server owner PIN)' : 'Email address'
            }
            placeholderTextColor={COLORS.textMuted}
            keyboardType="email-address"
            autoCapitalize="none"
          />

          {mode === 'pin' ? (
            <TextInput
              style={styles.input}
              value={pin}
              onChangeText={setPin}
              placeholder="Personal PIN"
              placeholderTextColor={COLORS.textMuted}
              secureTextEntry
              keyboardType="number-pad"
            />
          ) : (
            <TextInput
              style={styles.input}
              value={password}
              onChangeText={setPassword}
              placeholder="Password (min 6 chars)"
              placeholderTextColor={COLORS.textMuted}
              secureTextEntry
            />
          )}

          <TouchableOpacity
            style={styles.primaryBtn}
            onPress={handleSubmit}
            disabled={busy}
          >
            {busy ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.primaryBtnText}>
                {mode === 'login'
                  ? 'Sign In'
                  : mode === 'register'
                    ? 'Create Account'
                    : 'Unlock with PIN'}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: COLORS.bg },
  scroll: { flexGrow: 1, justifyContent: 'center', padding: 20 },
  brand: {
    fontSize: 34,
    fontWeight: '800',
    color: COLORS.primary,
    textAlign: 'center',
    letterSpacing: 0.5,
  },
  subtitle: {
    color: COLORS.textMuted,
    textAlign: 'center',
    marginTop: 6,
    marginBottom: 24,
    fontSize: 14,
    lineHeight: 20,
  },
  card: {
    backgroundColor: COLORS.card,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: COLORS.border,
  },
  sectionLabel: {
    color: COLORS.textMuted,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
    textTransform: 'uppercase',
  },
  serverRow: { flexDirection: 'row', gap: 8, alignItems: 'center', marginBottom: 8 },
  testBtn: {
    backgroundColor: COLORS.cardElevated,
    borderWidth: 1,
    borderColor: COLORS.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 10,
  },
  testBtnText: { color: COLORS.accent, fontWeight: '700', fontSize: 13 },
  serverStatus: { color: COLORS.accent, fontSize: 12, marginBottom: 12 },
  tabs: {
    flexDirection: 'row',
    backgroundColor: COLORS.bg,
    borderRadius: 10,
    padding: 4,
    marginTop: 8,
    marginBottom: 16,
  },
  tab: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 8 },
  tabActive: { backgroundColor: COLORS.cardElevated },
  tabText: { color: COLORS.textMuted, fontWeight: '600', fontSize: 13 },
  tabTextActive: { color: COLORS.text },
  input: {
    backgroundColor: COLORS.bg,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    color: COLORS.text,
    marginBottom: 12,
    fontSize: 15,
  },
  primaryBtn: {
    backgroundColor: COLORS.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginTop: 4,
  },
  primaryBtnText: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
