import net from 'node:net';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createScaleBridge } from './scale-bridge.mjs';

const cleanups = [];
const binding = { businessId: '21000000-0000-4000-8000-000000000001', counterId: '31000000-0000-4000-8000-000000000001', pairingToken: 'A'.repeat(43) };
const authorization = { Authorization: `Bearer ${binding.pairingToken}` };
afterEach(async () => { await Promise.all(cleanups.splice(0).reverse().map(cleanup => cleanup())); });

async function setup(command = '', options = {}) {
  const clients = new Set();
  const commands = [];
  const commandBytes = [];
  const server = net.createServer(client => {
    clients.add(client);
    client.on('data', data => { commands.push(data.toString()); commandBytes.push(data); });
    client.on('close', () => clients.delete(client));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(async () => { clients.forEach(client => client.destroy()); await new Promise(resolve => server.close(resolve)); });
  const bridge = createScaleBridge({ ...binding, host: '127.0.0.1', port: server.address().port, listenPort: 0, reconnectMilliseconds: 100, pollMilliseconds: 200, command, ...options });
  const address = await bridge.start();
  cleanups.push(() => bridge.stop());
  const url = `http://127.0.0.1:${address.port}/status`;
  const status = async () => (await fetch(url, { headers: { ...authorization, Origin: options.origins?.[0] || 'https://jaypos.co.ke' } })).json();
  await vi.waitFor(async () => expect((await status()).connected).toBe(true), { timeout: 3000 });
  return { bridge, clients, status, url, commands, commandBytes };
}

describe('local Ethernet scale connector', () => {
  it('requires pairing for every status request and does not expose readings to other websites', async () => {
    const { url, status } = await setup();
    expect((await fetch(url)).status).toBe(401);
    expect((await fetch(url, { headers: { Authorization: 'Bearer wrong-token', Origin: 'https://jaypos.co.ke' } })).status).toBe(401);
    expect((await fetch(url, { headers: { ...authorization, Origin: 'http://localhost:9999' } })).status).toBe(403);
    expect((await fetch(url, { headers: { ...authorization, Origin: 'https://untrusted.example' } })).status).toBe(403);
    expect(await status()).toMatchObject({ businessId: binding.businessId, counterId: binding.counterId });
    expect(JSON.stringify(await status())).not.toContain(binding.pairingToken);
  });

  it('requires explicit valid tenant binding and a strong token before opening sockets', () => {
    const options = { ...binding, host: '192.168.1.20', port: 9000 };
    expect(() => createScaleBridge({ ...options, pairingToken: '' })).toThrow('SCALE_PAIRING_TOKEN');
    expect(() => createScaleBridge({ ...options, pairingToken: 'short' })).toThrow('SCALE_PAIRING_TOKEN');
    expect(() => createScaleBridge({ ...options, businessId: 'invalid' })).toThrow('SCALE_BUSINESS_ID');
    expect(() => createScaleBridge({ ...options, counterId: undefined })).toThrow('SCALE_COUNTER_ID');
    for (const host of ['example.com', '8.8.8.8', '169.254.169.254', '192.168.1.20.example.com']) {
      expect(() => createScaleBridge({ ...options, host })).toThrow('private IPv4');
    }
    expect(() => createScaleBridge({ ...options, origins: ['*'] })).toThrow();
    expect(() => createScaleBridge({ ...options, origins: ['http://untrusted.example'] })).toThrow('exact HTTPS');
  });

  it('allows an explicitly configured local development origin but still requires pairing', async () => {
    const { url } = await setup('', { origins: ['http://localhost:5173'] });
    expect((await fetch(url, { headers: { ...authorization, Origin: 'http://localhost:5173' } })).status).toBe(200);
    expect((await fetch(url, { headers: { Origin: 'http://localhost:5173' } })).status).toBe(401);
  });

  it('records intermediate changes even when the latest reading returns to the same weight', async () => {
    const { clients, status } = await setup();
    const client = [...clients][0];
    client.write('ST,GS,1kg\r');
    await vi.waitFor(async () => expect((await status()).frame).toBe('ST,GS,1kg'));
    const captured = await status();
    client.write('US,GS,1kg\rST,GS,1kg\r');
    await vi.waitFor(async () => expect((await status()).sequence).toBe(captured.sequence + 2));
    const current = await status();
    expect(current.frame).toBe(captured.frame);
    expect(current.revision).toBe(captured.revision + 2);
    expect(current.sessionId).toBe(captured.sessionId);
  });

  it('reconnects a silent scale even while read commands are being written', async () => {
    const { status, commands } = await setup('READ\r', { idleMilliseconds: 700 });
    const first = await status();
    await vi.waitFor(async () => {
      const current = await status();
      expect(current.connected).toBe(true);
      expect(current.sessionId).not.toBe(first.sessionId);
    }, { timeout: 3000 });
    expect(commands.length).toBeGreaterThan(1);
  });

  it('preserves the exact configured single-byte command instead of UTF-8 encoding it', async () => {
    const { commandBytes } = await setup(String.fromCharCode(255) + '\r');
    await vi.waitFor(() => expect(commandBytes.length).toBeGreaterThan(0));
    expect(commandBytes[0]).toEqual(Buffer.from([255, 13]));
  });

  it('starts and stops concurrently without duplicate listeners or late reconnects', async () => {
    const { bridge, status } = await setup();
    const previous = await status();
    await Promise.all([bridge.stop(), bridge.stop()]);
    const [first, second] = await Promise.all([bridge.start(), bridge.start()]);
    expect(first.port).toBe(second.port);
    const restarted = async () => (await fetch(`http://127.0.0.1:${first.port}/status`, { headers: authorization })).json();
    await vi.waitFor(async () => expect((await restarted()).connected).toBe(true));
    expect((await restarted()).sessionId).not.toBe(previous.sessionId);
    expect(bridge.server.listenerCount('request')).toBe(1);
    expect(bridge.server.listenerCount('error')).toBe(0);
  });

  it('bounds pending writes and reconnects instead of queuing commands forever', async () => {
    vi.useFakeTimers();
    const socket = Object.assign(new EventEmitter(), {
      destroyed: false, setEncoding: vi.fn(), setKeepAlive: vi.fn(), setTimeout: vi.fn(),
      write: vi.fn().mockReturnValue(false),
      destroy: vi.fn(),
    });
    socket.destroy.mockImplementation(() => { socket.destroyed = true; socket.emit('close'); });
    const createConnection = vi.spyOn(net, 'createConnection').mockReturnValue(socket);
    const bridge = createScaleBridge({ ...binding, host: '127.0.0.1', port: 9000, listenPort: 0, command: 'READ\r', pollMilliseconds: 200 });
    try {
      await bridge.start();
      socket.emit('connect');
      vi.advanceTimersByTime(3001);
      expect(socket.write).toHaveBeenCalledOnce();
      expect(socket.destroy).toHaveBeenCalledOnce();
      expect(vi.getTimerCount()).toBe(1);
    } finally {
      await bridge.stop();
      expect(vi.getTimerCount()).toBe(0);
      createConnection.mockRestore();
      vi.useRealTimers();
    }
  });

  it('relays fragmented TCP frames and ages them without refreshing the measurement', async () => {
    const { clients, status } = await setup();
    const client = [...clients][0];
    client.write('ST,GS,+001.');
    expect((await status()).frame).toBe('');
    client.write('250kg\r\n');
    await vi.waitFor(async () => expect((await status()).frame).toBe('ST,GS,+001.250kg'));
    const before = await status();
    await new Promise(resolve => setTimeout(resolve, 30));
    const after = await status();
    expect(after.sequence).toBe(before.sequence);
    expect(after.ageMs).toBeGreaterThan(before.ageMs);
  });

  it('sends only the configured read command and reconnects after a dropped connection', async () => {
    const { clients, status, commands } = await setup('READ\r\n');
    await vi.waitFor(() => expect(commands.join('')).toContain('READ\r\n'));
    [...clients][0].destroy();
    await vi.waitFor(async () => expect((await status()).connected).toBe(true));
    await vi.waitFor(() => expect(commands.length).toBeGreaterThanOrEqual(2));
    expect((await status()).frame).toBe('');
  });

  it('restricts website origins, host headers, endpoints, and HTTP methods', async () => {
    const { url } = await setup();
    expect((await fetch(url, { headers: { Origin: 'https://untrusted.example' } })).status).toBe(403);
    const hostStatus = await new Promise((resolve, reject) => { http.get(url, { headers: { Host: 'untrusted.example' } }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject); });
    expect(hostStatus).toBe(403);
    expect((await fetch(url, { method: 'POST', headers: { Origin: 'https://jaypos.co.ke' } })).status).toBe(405);
    expect((await fetch(url.replace('/status', '/configure'))).status).toBe(404);
    const preflight = await fetch(url, { method: 'OPTIONS', headers: { Origin: 'https://jaypos.co.ke' } });
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('https://jaypos.co.ke');
    expect(preflight.headers.get('Access-Control-Allow-Private-Network')).toBe('true');
  });

  it('requires an explicit scale host and TCP port instead of guessing the ADLER protocol', () => {
    expect(() => createScaleBridge({ host: '', port: 0 })).toThrow('SCALE_HOST');
    expect(() => createScaleBridge({ host: '192.168.1.20', port: 99999 })).toThrow('SCALE_HOST');
  });
});
