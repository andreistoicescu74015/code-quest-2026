// Where the server is.

import Constants from 'expo-constants';
import { Platform } from 'react-native';

const SERVER_PORT = 3000;

/**
 * EXPO_PUBLIC_API_URL wins when it is set. Otherwise the server is assumed to run on the
 * machine that serves the application: the laptop itself for the browser, and for the phone
 * the address that Expo Go loaded the application from.
 */
export function apiUrl(): string {
  const configured = process.env.EXPO_PUBLIC_API_URL;
  if (configured) return configured.replace(/\/+$/, '');
  if (Platform.OS === 'web') return `http://localhost:${SERVER_PORT}`;
  const host = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
  return `http://${host}:${SERVER_PORT}`;
}

/** The address of the real-time channel: the same server, over ws or wss. */
export function socketUrl(): string {
  return `${apiUrl().replace(/^http/, 'ws')}/v1/ws`;
}
