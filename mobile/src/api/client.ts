import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import type {
  AcquisitionType,
  AdviceListItem,
  BuyAdvice,
  CompanyIntel,
  MarketOverview,
  NepseQuote,
  PortfolioActivity,
  PortfolioAiStrategy,
  PortfolioSnapshot,
  PriceAlertLog,
  ShareAdvice,
  ShareSale,
  ShareSummary,
  UserProfile,
} from '../types';

const STORAGE_KEYS = {
  SERVER_URL: 'nepseai:serverUrl',
  TOKEN: 'nepseai:token',
};

export function getDefaultServerUrl(): string {
  // Android emulator maps host localhost to 10.0.2.2
  if (Platform.OS === 'android') return 'http://10.0.2.2:4000';
  return 'http://localhost:4000';
}

export async function loadSavedServerUrl(): Promise<string> {
  const saved = await AsyncStorage.getItem(STORAGE_KEYS.SERVER_URL);
  return saved || getDefaultServerUrl();
}

export async function saveServerUrl(url: string): Promise<string> {
  const normalized = url.trim().replace(/\/+$/, '');
  await AsyncStorage.setItem(STORAGE_KEYS.SERVER_URL, normalized);
  return normalized;
}

export async function loadSavedToken(): Promise<string | null> {
  return AsyncStorage.getItem(STORAGE_KEYS.TOKEN);
}

export async function saveToken(token: string | null): Promise<void> {
  if (!token) {
    await AsyncStorage.removeItem(STORAGE_KEYS.TOKEN);
  } else {
    await AsyncStorage.setItem(STORAGE_KEYS.TOKEN, token);
  }
}

async function request<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    body?: unknown;
    token?: string | null;
    serverUrl?: string;
  } = {},
): Promise<T> {
  const baseUrl = options.serverUrl || (await loadSavedServerUrl());
  const token = options.token !== undefined ? options.token : await loadSavedToken();

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let json: any = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    json = { error: text };
  }

  if (!res.ok) {
    const message =
      typeof json?.error === 'string'
        ? json.error
        : json?.error?.formErrors?.[0] || `Request failed (${res.status})`;
    throw new Error(message);
  }

  return json as T;
}

export const api = {
  health: (serverUrl?: string) =>
    request<{ ok: boolean; nepseMarketHours: boolean; timestamp: string }>('/health', {
      serverUrl,
      token: null,
    }),

  register: (payload: { email: string; password: string; name: string }, serverUrl?: string) =>
    request<{ token: string; user: UserProfile }>('/api/auth/register', {
      method: 'POST',
      body: payload,
      serverUrl,
      token: null,
    }),

  login: (payload: { email: string; password: string }, serverUrl?: string) =>
    request<{ token: string; user: UserProfile }>('/api/auth/login', {
      method: 'POST',
      body: payload,
      serverUrl,
      token: null,
    }),

  pinLogin: (payload: { email?: string; pin: string }, serverUrl?: string) =>
    request<{ token: string; user: UserProfile }>('/api/auth/pin-login', {
      method: 'POST',
      body: payload,
      serverUrl,
      token: null,
    }),

  me: () => request<{ user: UserProfile }>('/api/auth/me'),

  getPortfolio: (refresh = false) =>
    request<PortfolioSnapshot>(`/api/portfolio${refresh ? '?refresh=true' : ''}`),

  getShareDetail: (symbol: string, refresh = false) =>
    request<{ share: ShareSummary }>(
      `/api/portfolio/share/${encodeURIComponent(symbol)}${refresh ? '?refresh=true' : ''}`,
    ),

  addLot: (payload: {
    symbol: string;
    companyName?: string;
    sector?: string;
    units: number;
    buyPrice: number;
    acquisitionType?: AcquisitionType;
    purchaseDate: string;
    targetSellPrice: number;
    stopLossPrice?: number | null;
    notes?: string | null;
    alertEnabled?: boolean;
  }) => request('/api/portfolio/lots', { method: 'POST', body: payload }),

  updateLot: (
    id: string,
    payload: Partial<{
      units: number;
      buyPrice: number;
      acquisitionType: AcquisitionType;
      purchaseDate: string;
      targetSellPrice: number;
      stopLossPrice: number | null;
      notes: string | null;
      alertEnabled: boolean;
    }>,
  ) => request(`/api/portfolio/lots/${id}`, { method: 'PATCH', body: payload }),

  deleteLot: (id: string) =>
    request(`/api/portfolio/lots/${id}`, { method: 'DELETE' }),

  getMarketOverview: (refresh = false) =>
    request<MarketOverview>(`/api/market/overview${refresh ? '?refresh=true' : ''}`),

  searchSecurities: (q: string) =>
    request<{ items: NepseQuote[] }>(`/api/market/search?q=${encodeURIComponent(q)}&limit=30`),

  getCompanyIntel: (symbol: string, refresh = false) =>
    request<CompanyIntel>(
      `/api/market/intel/${encodeURIComponent(symbol)}${refresh ? '?refresh=true' : ''}`,
    ),

  getShareAdvice: (symbol: string) =>
    request<ShareAdvice>(`/api/advice/${encodeURIComponent(symbol)}`),

  getBuyAdvice: (symbol: string) =>
    request<BuyAdvice>(`/api/advice/buy/${encodeURIComponent(symbol)}`),

  getAllAdvice: () => request<{ items: AdviceListItem[] }>('/api/advice'),

  addSale: (payload: {
    symbol: string;
    units: number;
    sellPrice: number;
    soldAt: string;
    netReceived: number | null;
  }) => request<{ sale: ShareSale }>('/api/portfolio/sales', { method: 'POST', body: payload }),

  deleteSale: (id: string) => request(`/api/portfolio/sales/${id}`, { method: 'DELETE' }),

  addDividend: (payload: { symbol: string; amount: number; receivedAt: string }) =>
    request('/api/portfolio/dividends', { method: 'POST', body: payload }),

  deleteDividend: (id: string) => request(`/api/portfolio/dividends/${id}`, { method: 'DELETE' }),

  getActivity: () => request<PortfolioActivity>('/api/portfolio/activity'),

  analyzePortfolio: () =>
    request<PortfolioAiStrategy>('/api/ai/portfolio', { method: 'POST' }),

  registerPushDevice: (payload: {
    expoPushToken: string;
    platform: string;
    deviceName?: string;
  }) => request('/api/notifications/register-device', { method: 'POST', body: payload }),

  getAlerts: () => request<{ alerts: PriceAlertLog[] }>('/api/notifications/alerts'),

  markAlertsRead: () => request('/api/notifications/alerts/mark-read', { method: 'POST' }),

  checkAlertsNow: () =>
    request<{ checkedLots: number; triggeredCount: number; pushesSent: number }>(
      '/api/notifications/check-now',
      { method: 'POST' },
    ),

  sendTestPush: () =>
    request<{ devicesCount: number; sent: number }>('/api/notifications/test-push', {
      method: 'POST',
    }),

  getSettings: () =>
    request<{
      name: string;
      email: string;
      hasCustomGeminiKey: boolean;
      hasServerFallbackGeminiKey: boolean;
      maskedGeminiKey: string | null;
      geminiModel: string;
      shortTermCgtRate: number;
      longTermCgtRate: number;
      isInstitutional: boolean;
      dpCharge: number;
      hasPin: boolean;
    }>('/api/settings'),

  updateSettings: (payload: {
    name?: string;
    geminiApiKey?: string | null;
    geminiModel?: string;
    shortTermCgtRate?: number;
    longTermCgtRate?: number;
    isInstitutional?: boolean;
    dpCharge?: number;
    pin?: string | null;
  }) => request('/api/settings', { method: 'PUT', body: payload }),
};
