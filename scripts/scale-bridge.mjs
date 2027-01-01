import http from 'node:http';
import net from 'node:net';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { ScaleFrameBuffer } from '../src/lib/scaleProtocol.ts';

const defaultOrigins = ['https://jaypos.co.ke', 'https://www.jaypos.co.ke', 'https://pos.jaypos.co.ke', 'https://jay-pos-ltd.onrender.com'];

export function createScaleBridge({ host, port, businessId, counterId, pairingToken, listenPort = 17860, origins = defaultOrigins, command = '', pollMilliseconds = 1000, reconnectMilliseconds = 3000, idleMilliseconds = 30000 }) {
  if (typeof host !== 'string' || !host.trim() || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Set SCALE_HOST to the scale IP address and SCALE_PORT to its documented TCP weight-output port.');
  const address = host.split('.').map(Number);
  if (net.isIP(host) !== 4 || !(address[0] === 10 || address[0] === 127 || (address[0] === 192 && address[1] === 168) || (address[0] === 172 && address[1] >= 16 && address[1] <= 31))) throw new Error('Use a literal private IPv4 scale address, not a public host or DNS name.');
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuid.test(businessId || '') || !uuid.test(counterId || '')) throw new Error('Set SCALE_BUSINESS_ID and SCALE_COUNTER_ID to this counter’s saved identifiers.');
  if (typeof pairingToken !== 'string' || !/^[A-Za-z0-9_-]{43,128}$/.test(pairingToken)) throw new Error('Set SCALE_PAIRING_TOKEN to a securely generated token of at least 32 random bytes encoded as base64url.');
  if (!Number.isInteger(listenPort) || listenPort < 0 || listenPort > 65535) throw new Error('Invalid local connector port.');
  if (!Number.isFinite(pollMilliseconds) || pollMilliseconds < 200 || !Number.isFinite(reconnectMilliseconds) || reconnectMilliseconds < 100) throw new Error('Invalid polling or reconnect interval.');
  if (!Number.isFinite(idleMilliseconds) || idleMilliseconds < 200 || idleMilliseconds > 3600000) throw new Error('Invalid scale inactivity timeout.');
  if (typeof command !== 'string' || command.length > 256 || Array.from(command).some(character => character.charCodeAt(0) > 255)) throw new Error('The optional scale read command must be at most 256 single-byte characters.');
  const allowedOrigins = new Set(origins);
  for (const origin of allowedOrigins) {
    const url = new URL(origin);
    if (url.origin !== origin || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) throw new Error('Allowed origins must be exact HTTPS origins or explicit localhost development origins.');
  }
  const expectedAuthorization = Buffer.from(`Bearer ${pairingToken}`);
  let socket = null;
  let reconnectTimer = null;
  let pollTimer = null;
  let writeTimer = null;
  let receiveTimer = null;
  let starting = null;
  let stopping = null;
  let stopped = true;
  let connected = false;
  let frame = '';
  let receivedAt = 0;
  let receivedWallAt = 0;
  let sequence = 0;
  let revision = 0;
  let sessionId = '';
  const resetReading = () => { frame = ''; receivedAt = 0; receivedWallAt = 0; sequence += 1; revision += 1; };
  const connect = () => {
    if (stopped) return;
    const buffer = new ScaleFrameBuffer();
    const connection = net.createConnection({ host, port });
    socket = connection;
    const active = () => !stopped && socket === connection;
    const awaitData = () => {
      clearTimeout(receiveTimer);
      receiveTimer = setTimeout(() => connection.destroy(), idleMilliseconds);
    };
    connection.setEncoding('utf8');
    connection.setKeepAlive(true, 5000);
    connection.setTimeout(5000);
    connection.on('connect', () => {
      if (!active()) { connection.destroy(); return; }
      connection.setTimeout(0);
      awaitData();
      connected = true;
      sessionId = randomUUID();
      resetReading();
      if (command) {
        let pending = false;
        const write = () => {
          if (!active() || connection.destroyed || pending) return;
          pending = true;
          writeTimer = setTimeout(() => connection.destroy(), 3000);
          connection.write(Buffer.from(command, 'latin1'), error => {
            if (!active()) return;
            clearTimeout(writeTimer);
            writeTimer = null;
            pending = false;
            if (error) connection.destroy();
          });
        };
        write();
        pollTimer = setInterval(write, pollMilliseconds);
      }
    });
    connection.on('data', chunk => {
      if (!active()) return;
      awaitData();
      for (const next of buffer.push(chunk)) {
        if (frame !== next) revision += 1;
        frame = next; receivedAt = performance.now(); receivedWallAt = Date.now(); sequence += 1;
      }
    });
    connection.on('timeout', () => connection.destroy());
    connection.on('error', () => { if (active()) { connected = false; resetReading(); } });
    connection.on('close', () => {
      if (!active()) return;
      connected = false;
      resetReading();
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
      clearTimeout(writeTimer);
      writeTimer = null;
      clearTimeout(receiveTimer);
      receiveTimer = null;
      if (!stopped) reconnectTimer = setTimeout(connect, reconnectMilliseconds);
    });
  };
  const server = http.createServer((request, response) => {
    const hostname = (request.headers.host || '').split(':')[0];
    if (!['127.0.0.1', 'localhost'].includes(hostname)) { response.writeHead(403); response.end(); return; }
    const origin = request.headers.origin;
    const allowed = !origin || allowedOrigins.has(origin);
    if (!allowed) { response.writeHead(403); response.end(); return; }
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Cache-Control', 'no-store');
    response.setHeader('Vary', 'Origin');
    if (origin) response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Access-Control-Allow-Private-Network', 'true');
    if (request.method === 'OPTIONS') { response.writeHead(204); response.end(); return; }
    if (request.url !== '/status') { response.writeHead(404); response.end(JSON.stringify({ error: 'Not found.' })); return; }
    if (request.method !== 'GET') { response.writeHead(405); response.end(JSON.stringify({ error: 'Method not allowed.' })); return; }
    const authorization = Buffer.from(request.headers.authorization || '');
    if (authorization.length !== expectedAuthorization.length || !timingSafeEqual(authorization, expectedAuthorization)) { response.writeHead(401); response.end(JSON.stringify({ error: 'Connector pairing required.' })); return; }
    const ageMs = frame ? Date.now() < receivedWallAt ? Number.MAX_SAFE_INTEGER : Math.max(0, Date.now() - receivedWallAt, performance.now() - receivedAt) : null;
    response.end(JSON.stringify({ service: 'jay-pos-scale-bridge', businessId, counterId, connected, frame, sequence, revision, sessionId, ageMs }));
  });
  server.requestTimeout = 5000;
  server.headersTimeout = 5000;
  server.keepAliveTimeout = 1000;
  server.maxConnections = 64;
  server.setTimeout(10000, connection => connection.destroy());
  return {
    server,
    async start() {
      if (stopping) await stopping;
      if (starting) return starting;
      if (!stopped) return server.address();
      stopped = false;
      starting = new Promise((resolve, reject) => {
        const onError = error => reject(error);
        server.once('error', onError);
        server.listen(listenPort, '127.0.0.1', () => { server.off('error', onError); resolve(); });
      }).then(() => { connect(); return server.address(); }).catch(error => { stopped = true; throw error; }).finally(() => { starting = null; });
      return starting;
    },
    async stop() {
      if (stopping) return stopping;
      stopped = true;
      stopping = (async () => {
        await starting?.catch(() => undefined);
        clearTimeout(reconnectTimer);
        clearInterval(pollTimer);
        clearTimeout(writeTimer);
        clearTimeout(receiveTimer);
        reconnectTimer = null; pollTimer = null; writeTimer = null; receiveTimer = null;
        const previous = socket;
        socket = null;
        previous?.destroy();
        connected = false; resetReading();
        server.closeAllConnections();
        if (server.listening) await new Promise(resolve => server.close(resolve));
      })().finally(() => { stopping = null; });
      return stopping;
    },
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const command = (process.env.SCALE_READ_COMMAND || '').replace(/\\r/g, '\r').replace(/\\n/g, '\n').replace(/\\x([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    const bridge = createScaleBridge({ host: process.env.SCALE_HOST, port: Number(process.env.SCALE_PORT), businessId: process.env.SCALE_BUSINESS_ID, counterId: process.env.SCALE_COUNTER_ID, pairingToken: process.env.SCALE_PAIRING_TOKEN, listenPort: Number(process.env.SCALE_BRIDGE_PORT || 17860), command, pollMilliseconds: Number(process.env.SCALE_POLL_MS || 1000), idleMilliseconds: Number(process.env.SCALE_IDLE_MS || 30000), origins: [...defaultOrigins, ...(process.env.SCALE_ALLOWED_ORIGINS || '').split(',').map(value => value.trim()).filter(Boolean)] });
    const address = await bridge.start();
    console.log(`Jay POS scale connector listening at http://127.0.0.1:${address.port}`);
    console.log('Open the butchery POS, select Ethernet, and allow local-network access when prompted.');
    const shutdown = async () => { await bridge.stop(); process.exit(0); };
    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Scale connector failed to start.');
    process.exitCode = 1;
  }
}
