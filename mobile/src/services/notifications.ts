import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from '../api/client';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

export interface PushRegistrationStatus {
  granted: boolean;
  expoPushToken: string | null;
  mode: 'remote-push' | 'local-only';
  note: string;
}

export async function setupPushNotifications(): Promise<PushRegistrationStatus> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('price-alerts', {
      name: 'NEPSE Price Alerts',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#10B981',
    });
  }

  const existing = await Notifications.getPermissionsAsync();
  let finalStatus = existing.status;
  if (finalStatus !== 'granted') {
    const requested = await Notifications.requestPermissionsAsync();
    finalStatus = requested.status;
  }

  if (finalStatus !== 'granted') {
    return {
      granted: false,
      expoPushToken: null,
      mode: 'local-only',
      note: 'Notification permission denied in Android settings.',
    };
  }

  if (!Device.isDevice) {
    return {
      granted: true,
      expoPushToken: null,
      mode: 'local-only',
      note: 'Emulator detected: local alerts enabled (remote push requires a physical device + Dev Build).',
    };
  }

  // Expo Go on Android (SDK 53+) cannot receive remote push tokens without a Development Build
  const isExpoGo = Constants.appOwnership === 'expo';
  if (Platform.OS === 'android' && isExpoGo) {
    return {
      granted: true,
      expoPushToken: null,
      mode: 'local-only',
      note: 'Running in Expo Go: foreground local notifications active. Build an Android Dev/APK build for remote background push.',
    };
  }

  try {
    const projectId =
      Constants?.expoConfig?.extra?.eas?.projectId ?? Constants?.easConfig?.projectId;
    const tokenRes = projectId
      ? await Notifications.getExpoPushTokenAsync({ projectId })
      : await Notifications.getExpoPushTokenAsync();

    const expoPushToken = tokenRes.data;
    await api.registerPushDevice({
      expoPushToken,
      platform: Platform.OS,
      deviceName: Device.modelName || undefined,
    });

    return {
      granted: true,
      expoPushToken,
      mode: 'remote-push',
      note: 'Remote push notifications active.',
    };
  } catch (err) {
    return {
      granted: true,
      expoPushToken: null,
      mode: 'local-only',
      note: `Local alerts active (remote push token unavailable: ${(err as Error).message}).`,
    };
  }
}

export async function triggerLocalPriceAlert(
  symbol: string,
  ltp: number,
  targetPrice: number,
): Promise<void> {
  await Notifications.scheduleNotificationAsync({
    content: {
      title: `Target Reached: ${symbol}`,
      body: `${symbol} is now Rs. ${ltp.toFixed(2)} (above your target Rs. ${targetPrice.toFixed(2)})`,
      sound: 'default',
    },
    trigger: null,
  });
}
