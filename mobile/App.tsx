import React, { useEffect } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { DarkTheme, NavigationContainer } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider, useAuth } from './src/context/AuthContext';
import { AiAdvisorScreen } from './src/screens/AiAdvisorScreen';
import { AnalyzeScreen } from './src/screens/AnalyzeScreen';
import { AlertsScreen } from './src/screens/AlertsScreen';
import { HistoryScreen } from './src/screens/HistoryScreen';
import { LoginScreen } from './src/screens/LoginScreen';
import {
  PortfolioScreen,
  type PortfolioStackParamList,
} from './src/screens/PortfolioScreen';
import { SettingsScreen } from './src/screens/SettingsScreen';
import { ShareDetailScreen } from './src/screens/ShareDetailScreen';
import { setupPushNotifications } from './src/services/notifications';
import { COLORS } from './src/theme';

const Stack = createNativeStackNavigator<PortfolioStackParamList>();
const Tab = createBottomTabNavigator();

const NavTheme = {
  ...DarkTheme,
  colors: {
    ...DarkTheme.colors,
    background: COLORS.bg,
    card: COLORS.card,
    text: COLORS.text,
    border: COLORS.border,
    primary: COLORS.primary,
  },
};

function PortfolioStackNavigator() {
  return (
    <Stack.Navigator
      screenOptions={{
        headerStyle: { backgroundColor: COLORS.card },
        headerTintColor: COLORS.text,
        headerShadowVisible: false,
      }}
    >
      <Stack.Screen
        name="PortfolioHome"
        component={PortfolioScreen}
        options={{ title: 'NepseAI' }}
      />
      <Stack.Screen
        name="ShareDetail"
        component={ShareDetailScreen}
        options={{ title: 'Share Details' }}
      />
      <Stack.Screen name="History" component={HistoryScreen} options={{ title: 'Sales & Dividends' }} />
    </Stack.Navigator>
  );
}

function AuthenticatedTabs() {
  useEffect(() => {
    setupPushNotifications().catch(() => {});
  }, []);

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerStyle: { backgroundColor: COLORS.card },
        headerTintColor: COLORS.text,
        tabBarStyle: {
          backgroundColor: COLORS.card,
          borderTopColor: COLORS.border,
        },
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.textMuted,
        tabBarIcon: ({ color, size }) => {
          const iconMap: Record<string, keyof typeof Ionicons.glyphMap> = {
            Portfolio: 'briefcase-outline',
            Analyze: 'search-outline',
            'AI Advisor': 'sparkles-outline',
            Alerts: 'notifications-outline',
            Settings: 'settings-outline',
          };
          return <Ionicons name={iconMap[route.name] || 'ellipse'} size={size} color={color} />;
        },
      })}
    >
      <Tab.Screen
        name="Portfolio"
        component={PortfolioStackNavigator}
        options={{ headerShown: false }}
      />
      <Tab.Screen name="Analyze" component={AnalyzeScreen} />
      <Tab.Screen name="AI Advisor" component={AiAdvisorScreen} />
      <Tab.Screen name="Alerts" component={AlertsScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
}

function RootRouter() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: COLORS.bg,
          justifyContent: 'center',
          alignItems: 'center',
        }}
      >
        <ActivityIndicator size="large" color={COLORS.primary} />
      </View>
    );
  }

  return (
    <NavigationContainer theme={NavTheme}>
      {user ? <AuthenticatedTabs /> : <LoginScreen />}
    </NavigationContainer>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider>
        <StatusBar style="light" />
        <RootRouter />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
