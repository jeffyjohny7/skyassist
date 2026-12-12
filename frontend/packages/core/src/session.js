import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * The signed-in user's short-lived token (30 min for passengers).
 * Kept in memory; on web also in sessionStorage so a page refresh doesn't sign you out
 * (it is gone when the tab closes). Expired tokens sign you out automatically.
 */
const KEY = 'skyassist.session';
const storage = Platform.OS === 'web' && typeof window !== 'undefined' ? window.sessionStorage : null;
const listeners = new Set();
let session = null;
let expiryTimer = null;

function load() {
  try {
    const s = JSON.parse(storage?.getItem(KEY) ?? 'null');
    return s && new Date(s.expiresAt) > new Date() ? s : null;
  } catch {
    return null;
  }
}

function emit() { listeners.forEach((l) => l()); }

function arm() {
  clearTimeout(expiryTimer);
  if (session) expiryTimer = setTimeout(() => clearSession('expired'), new Date(session.expiresAt) - Date.now());
}

export function setSession(s) {
  session = { ...s, endedReason: null };
  storage?.setItem(KEY, JSON.stringify(session));
  arm();
  emit();
}

export function clearSession(reason = 'signed_out') {
  session = reason === 'signed_out' ? null : { endedReason: reason };
  storage?.removeItem(KEY);
  clearTimeout(expiryTimer);
  emit();
}

export const getSession = () => (session?.token ? session : null);

export function useSession() {
  return useSyncExternalStore((l) => { listeners.add(l); return () => listeners.delete(l); }, () => session);
}

session = load();
arm();
