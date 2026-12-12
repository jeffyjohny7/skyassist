import { WebSocketServer } from 'ws';
import { liveConnections, liveMessages } from '../metrics.js';

/**
 * WebSocket hub at /live: how the phone hears about changes the moment they happen.
 *
 *  1. The app connects, then sends {"type":"auth","token":"<JWT>"} as its FIRST message.
 *     Tokens never go in the URL (URLs end up in proxy logs). No valid token in 5 s -> closed (4401).
 *  2. The SERVER picks the rooms from the token: a client cannot subscribe itself to another
 *     passenger's PNR. Same rule as GraphQL: identity comes from the token only.
 *  3. publish(room, type, data) sends to every socket in that room on THIS instance.
 *     Every BFF instance reads every Kafka event, so it doesn't matter which instance a phone hit.
 */
export function createLiveHub({
  server, authenticate, roomsFor, logger,
  path = '/live', allowedOrigins = ['*'], authTimeoutMs = 5_000, heartbeatMs = 30_000,
}) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 });
  const rooms = new Map(); // room -> Set<WebSocket>
  let signedIn = 0;

  const originAllowed = (origin) => allowedOrigins.includes('*') || !origin || allowedOrigins.includes(origin);

  server.on('upgrade', (req, socket, head) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    if (pathname !== path || !originAllowed(req.headers.origin)) {
      socket.end(`HTTP/1.1 ${pathname !== path ? '404 Not Found' : '403 Forbidden'}\r\nConnection: close\r\n\r\n`);
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  const send = (ws, type, data) => ws.readyState === ws.OPEN && ws.send(JSON.stringify({ type, data, at: new Date().toISOString() }));
  const join = (ws, room) => {
    if (!rooms.has(room)) rooms.set(room, new Set());
    rooms.get(room).add(ws);
    ws.rooms.add(room);
  };
  const leave = (ws, room) => {
    rooms.get(room)?.delete(ws);
    if (rooms.get(room)?.size === 0) rooms.delete(room);
    ws.rooms.delete(room);
  };

  wss.on('connection', (ws) => {
    ws.isAlive = true;
    ws.rooms = new Set();
    ws.on('pong', () => { ws.isAlive = true; });
    const authTimer = setTimeout(() => ws.close(4401, 'auth timeout'), authTimeoutMs);

    ws.on('message', async (raw) => {
      let msg;
      try { msg = JSON.parse(raw.toString()); } catch { ws.close(4400, 'bad message'); return; }
      if (msg?.type === 'ping') { send(ws, 'pong', {}); return; }
      if (msg?.type !== 'auth' || ws.user || ws.authenticating) return; // the app never sends anything else
      ws.authenticating = true;

      const user = await authenticate(typeof msg.token === 'string' ? msg.token : '');
      clearTimeout(authTimer);
      if (!user || user.error) {
        send(ws, 'error', { code: user?.error ?? 'UNAUTHENTICATED' });
        ws.close(4401, 'unauthenticated');
        return;
      }
      let list = [];
      try { list = await roomsFor(user); } catch (err) { logger.warn({ err: err.message }, 'live: could not resolve rooms'); }
      if (ws.readyState !== ws.OPEN) return; // the client left while we were checking
      ws.user = user;
      list.forEach((r) => join(ws, r));
      signedIn += 1;
      liveConnections.set(signedIn);
      if (user.exp) {
        // The token's life ends -> so does the socket. The app signs in again and reconnects.
        ws.expiryTimer = setTimeout(() => { send(ws, 'error', { code: 'TOKEN_EXPIRED' }); ws.close(4401, 'token expired'); },
          Math.max(0, user.exp * 1000 - Date.now()));
      }
      send(ws, 'ready', { role: user.role });
    });

    ws.on('close', () => {
      clearTimeout(authTimer);
      clearTimeout(ws.expiryTimer);
      [...ws.rooms].forEach((r) => leave(ws, r));
      if (ws.user) { signedIn -= 1; liveConnections.set(signedIn); }
    });
    ws.on('error', (err) => logger.debug({ err: err.message }, 'live socket error'));
  });

  // Phones drop off networks without saying goodbye: ping every 30 s, drop sockets that don't answer.
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) { ws.terminate(); continue; }
      ws.isAlive = false;
      ws.ping();
    }
  }, heartbeatMs);
  heartbeat.unref();

  function publish(room, type, data) {
    const members = rooms.get(room);
    if (!members?.size) return 0;
    const payload = JSON.stringify({ type, data, at: new Date().toISOString() });
    let sent = 0;
    for (const ws of members) {
      if (ws.readyState === ws.OPEN) { ws.send(payload); sent += 1; }
    }
    if (sent) liveMessages.inc({ type }, sent);
    return sent;
  }

  /** After a rebooking: this passenger's sockets now follow the new flight. */
  function moveToFlight(passengerId, flightId) {
    for (const ws of rooms.get(`passenger:${passengerId}`) ?? []) {
      [...ws.rooms].filter((r) => r.startsWith('flight:')).forEach((r) => leave(ws, r));
      join(ws, `flight:${flightId}`);
    }
  }

  function close() {
    clearInterval(heartbeat);
    for (const ws of wss.clients) ws.close(1001, 'server shutting down');
    wss.close();
  }

  return { publish, moveToFlight, close, stats: () => ({ sockets: signedIn, rooms: rooms.size }) };
}
