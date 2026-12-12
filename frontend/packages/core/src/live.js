import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { LIVE_URL } from './config';
import { clearSession, useSession } from './session';

/**
 * One WebSocket per app (not per screen). Every micro-frontend subscribes to the event types it cares
 * about with useLiveEvent('flight.updated', fn). The token is sent as the first message, never in the URL.
 * Dropped connection -> reconnect with exponential backoff + jitter, so 10,000 phones coming back
 * after a network blip don't all reconnect in the same second.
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

    const connect = () => {
      setStatus('connecting');
      ws = new WebSocket(LIVE_URL);
      ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token }));
      ws.onmessage = (e) => {
        let msg;
        try { msg = JSON.parse(e.data); } catch { return; }
        if (msg.type === 'ready') { attempt = 0; setStatus('online'); }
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

    connect();
    return () => { stopped = true; clearTimeout(timer); ws?.close(1000); };
  }, [token]);

  const value = useMemo(() => ({ status, subscribe }), [status, subscribe]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export const useLiveStatus = () => useContext(LiveContext).status;

/** Run `handler(data)` whenever a live message of `type` arrives ('*' = every message). */
export function useLiveEvent(type, handler) {
  const { subscribe } = useContext(LiveContext);
  const ref = useRef(handler);
  useEffect(() => { ref.current = handler; }, [handler]);
  useEffect(() => subscribe(type, (data, msg) => ref.current(data, msg)), [type, subscribe]);
}
