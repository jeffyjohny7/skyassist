import { Platform } from 'react-native';
import Constants from 'expo-constants';

const BFF_PORT = 4000;

/**
 * Where is the BFF? Worked out at runtime so the SAME build runs everywhere:
 *  1. EXPO_PUBLIC_BFF_URL, if set (a deployed URL, or a public Codespaces port for a real phone)
 *  2. Web in GitHub Codespaces: https://<name>-8081.app.github.dev  ->  https://<name>-4000.app.github.dev
 *  3. Web elsewhere: same host as the page, port 4000
 *  4. Expo Go on a phone: the computer that Metro is serving from
 *  5. Android emulator reaches the host computer at 10.0.2.2
 */
export function resolveBffUrl() {
  if (process.env.EXPO_PUBLIC_BFF_URL) return process.env.EXPO_PUBLIC_BFF_URL.replace(/\/$/, '');
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const { protocol, hostname } = window.location;
    const codespace = /^(.+)-\d+\.app\.github\.dev$/.exec(hostname);
    if (codespace) return `https://${codespace[1]}-${BFF_PORT}.app.github.dev`;
    return `${protocol}//${hostname}:${BFF_PORT}`;
  }
  const hostUri = Constants.expoConfig?.hostUri; // e.g. "192.168.1.20:8081"
  if (hostUri) return `http://${hostUri.split(':')[0]}:${BFF_PORT}`;
  return Platform.OS === 'android' ? `http://10.0.2.2:${BFF_PORT}` : `http://localhost:${BFF_PORT}`;
}

export const BFF_URL = resolveBffUrl();
export const LIVE_URL = `${BFF_URL.replace(/^http/, 'ws')}/live`;
