import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { LIVE_URL } from './config';
import { clearSession, useSession } from './session';

/**
 * One WebSocket per app (not per screen). Every micro-frontend subscribes to the event types it cares
 * about with useLiveEvent('flight.updated', fn). The token is sent as the first message, never in the URL.
 * Dropped connection -> reconnect with exponential backoff + jitter, so 10,000 phones coming back
 * after a network blip don't all reconnect in the same second.
 *
 * Catch-up: events sent while the phone was asleep, in the background or offline are gone. So whenever
 * the socket reconnects or the app comes back on screen, a 'resync' signal tells every screen to
 * refetch. Live events make it instant; resync makes it correct.
 */
const LiveContext = createContext({ status: 'offline', subscribe: () => () => {} });

export function LiveProvider({ children }) {
  const token = useSession()?.token;
  const [status, setStatus] = useState('offline');
  const handlers = useRef(new Map()); // type -> Set<fn>

  const subscribe = useCallback((type, fn) => {
    if (!handlers.current.has(type)) handlers.current.set(type, new Set());
    handlers.current.get(type).add(fn);
    return () => handlers.current.get(type)?.delete(fn);
  }, []);

  useEffect(() => {
    if (!token) { setStatus('offline'); return undefined; }
    let ws;
    let stopped = false;
    let attempt = 0;
    let timer;
    let connectedBefore = false;
    const emit = (type) => handlers.current.get(type)?.forEach((fn) => fn({}, { type }));

    const connect = () => {
      setStatus('connecting');
      ws = new WebSocket(LIVE_URL);
      ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }));
      ws.onmessage = (e) => {
        let msg;
        try { msg = JSON.parse(e.data); } catch { return; }
        if (msg.type === 'ready') {
          attempt = 0;
          setStatus('online');
          if (connectedBefore) emit('resync'); // we may have missed events while disconnected
          connectedBefore = true;
        }
        if (msg.type === 'error' && ['TOKEN_EXPIRED', 'INVALID_TOKEN'].includes(msg.data?.code)) {
          stopped = true;
          clearSession('expired');
        }
        handlers.current.get(msg.type)?.forEach((fn) => fn(msg.data, msg));
        handlers.current.get('*')?.forEach((fn) => fn(msg.data, msg));
      };
      ws.onerror = () => {};
      ws.onclose = () => {
        if (stopped) { setStatus('offline'); return; }
        attempt += 1;
        setStatus('connecting');
        timer = setTimeout(connect, Math.min(10_000, 1000 * 2 ** Math.min(attempt - 1, 4)) + Math.random() * 500);
      };
    };

    // Back on screen: refresh what's shown, and reconnect now if the socket died while we were away.
    const wake = () => {
      if (stopped) return;
      emit('resync');
      if (!ws || ws.readyState === WebSocket.CLOSED) {
        clearTimeout(timer);
        attempt = 0;
        connect();
      }
    };
    const onVisible = () => { if (document.visibilityState === 'visible') wake(); };
    let appStateSub;
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.addEventListener('visibilitychange', onVisible);
    else appStateSub = AppState.addEventListener('change', (s) => { if (s === 'active') wake(); });

    connect();
    return () => {
      stopped = true;
      clearTimeout(timer);
      ws?.close(1000);
      if (Platform.OS === 'web' && typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVisible);
      appStateSub?.remove();
    };
  }, [token]);

  const value = useMemo(() => ({ status, subscribe }), [status, subscribe]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export const useLiveStatus = () => useContext(LiveContext).status;

/** Run `handler(data)` whenever a live message of `type` arrives ('*' = every message, 'resync' = refetch now). */
export function useLiveEvent(type, handler) {
  const { subscribe } = useContext(LiveContext);
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; }, [handler]);
  useEffect(() => subscribe(type, (data, msg) => ref.current(data, msg)), [type, subscribe]);
}
