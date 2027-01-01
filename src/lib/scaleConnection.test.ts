import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultScaleSettings, loadScaleSettings, ScaleConnection, scaleReadingForSale, validateScaleSettings } from './scaleConnection';

const connections: ScaleConnection[] = [];
const settings = { ...defaultScaleSettings };
const settle = async () => { for (let turn = 0; turn < 12; turn += 1) await Promise.resolve(); };

function serialFixture() {
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const port = Object.assign(new EventTarget(), {
    readable: new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } }),
    open: vi.fn().mockResolvedValue(undefined), close: vi.fn().mockResolvedValue(undefined),
  });
  const serial = Object.assign(new EventTarget(), { requestPort: vi.fn().mockResolvedValue(port), getPorts: vi.fn().mockResolvedValue([port]) });
  port.open.mockImplementation(async () => {
    port.readable = new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } });
  });
  vi.stubGlobal('navigator', { serial });
  const connection = new ScaleConnection();
  connections.push(connection);
  return {
    connection, port, serial,
    send: async (text: string) => { stream.enqueue(new TextEncoder().encode(text)); await settle(); },
    end: async () => { stream.close(); await settle(); },
    interrupt: async () => {
      const previous = stream;
      port.readable = new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } });
      previous.error(new Error('Recoverable serial framing error'));
      await settle();
    },
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('navigator', {});
  vi.stubGlobal('localStorage', { getItem: vi.fn().mockReturnValue(null), setItem: vi.fn() });
});
afterEach(async () => {
  await Promise.all(connections.splice(0).map(connection => connection.disconnect()));
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('serial scale connection', () => {
  it('survives a simulated 24-hour shift with 2,880 readings and 24 reconnects without accumulating timers', async () => {
    const { connection, port, send } = serialFixture();
    const addListener = vi.spyOn(port, 'addEventListener');
    const removeListener = vi.spyOn(port, 'removeEventListener');
    const shiftSettings = { ...settings, timeoutSeconds: 60 };
    await connection.connect(shiftSettings);
    for (let sample = 0; sample < 2880; sample += 1) {
      vi.advanceTimersByTime(30000);
      await send(`ST,GS,${1 + sample % 10 / 10}kg\r`);
      expect(scaleReadingForSale(connection.getSnapshot(), 'kg', false, Date.now(), 60)).not.toBeNull();
      if (sample % 120 === 119) {
        await connection.disconnect();
        expect(vi.getTimerCount()).toBe(0);
        await connection.connect(shiftSettings, true);
      }
      expect(vi.getTimerCount()).toBe(1);
    }
    await connection.disconnect();
    expect(port.open).toHaveBeenCalledTimes(25);
    expect(port.close).toHaveBeenCalledTimes(25);
    expect(removeListener).toHaveBeenCalledTimes(addListener.mock.calls.length);
    expect(vi.getTimerCount()).toBe(0);
  }, 30000);

  it('recovers repeated nonfatal serial errors without accepting the truncated remainder', async () => {
    const { connection, port, send, interrupt } = serialFixture();
    await connection.connect(settings);
    await send('ST,GS,1kg\r');
    for (let interruption = 0; interruption < 100; interruption += 1) {
      const captured = connection.getSnapshot();
      await send('ST,GS,9.');
      await interrupt();
      expect(connection.getSnapshot()).toMatchObject({ connected: true, status: 'invalid', reading: null });
      await send('250kg\r');
      expect(connection.getSnapshot().reading).toBeNull();
      await send('ST,GS,1kg\r');
      expect(connection.getSnapshot().status).toBe('stable');
      expect(connection.getSnapshot().validityId).toBeGreaterThan(captured.validityId);
      expect(vi.getTimerCount()).toBe(1);
    }
    expect(port.open).toHaveBeenCalledOnce();
  });

  it('stops safely when serial recovery repeatedly fails without a valid new record', async () => {
    const { connection, interrupt } = serialFixture();
    await connection.connect(settings);
    for (let failure = 0; failure < 4; failure += 1) await interrupt();
    expect(connection.getSnapshot()).toMatchObject({ connected: false, reading: null });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not hang forever when a device refuses to close', async () => {
    const { connection, port } = serialFixture();
    await connection.connect(settings);
    port.close.mockImplementationOnce(() => new Promise(() => undefined));
    const disconnect = connection.disconnect();
    await settle();
    await vi.advanceTimersByTimeAsync(1600);
    await disconnect;
    expect(connection.getSnapshot().status).toBe('disconnected');
    expect(vi.getTimerCount()).toBe(0);
    await connection.connect(settings);
    expect(connection.getSnapshot().connected).toBe(true);
  });

  it('bounds cancellation of an unresponsive serial reader and still attempts to close the port', async () => {
    const { connection, port } = serialFixture();
    port.open.mockImplementationOnce(async () => {
      port.readable = new ReadableStream({ cancel: () => new Promise(() => undefined) });
    });
    await connection.connect(settings);
    const disconnect = connection.disconnect();
    await vi.advanceTimersByTimeAsync(1600);
    await disconnect;
    expect(port.close).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('closes an old port that opens after its setup timed out', async () => {
    const { connection, port } = serialFixture();
    let finishOpen!: () => void;
    port.open.mockImplementationOnce(() => new Promise<void>(resolve => { finishOpen = resolve; }));
    const attempt = connection.connect(settings);
    const rejected = expect(attempt).rejects.toThrow('timed out');
    await settle();
    await vi.advanceTimersByTimeAsync(10001);
    await rejected;
    finishOpen();
    await settle();
    expect(port.close).toHaveBeenCalledOnce();
    expect(connection.getSnapshot().status).toBe('error');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels an outstanding permission prompt without opening its eventual selection', async () => {
    const { connection, port, serial } = serialFixture();
    let choose!: (selected: typeof port) => void;
    serial.requestPort.mockImplementationOnce(() => new Promise(resolve => { choose = resolve; }));
    const attempt = connection.connect(settings);
    await settle();
    await connection.disconnect();
    choose(port);
    await attempt;
    expect(port.open).not.toHaveBeenCalled();
    expect(connection.getSnapshot().connected).toBe(false);
  });

  it('does not revive an expired reading when the system clock moves backwards', async () => {
    const { connection, send } = serialFixture();
    await connection.connect(settings);
    await send('ST,GS,1kg\r');
    const captured = connection.getSnapshot();
    await vi.advanceTimersByTimeAsync(6000);
    vi.setSystemTime(captured.receivedAt + 1000);
    expect(scaleReadingForSale(captured, 'kg', false)).toBeNull();
  });

  it('invalidates a pre-sleep capture before accepting an identical reading after wake', async () => {
    const { connection, send } = serialFixture();
    await connection.connect(settings);
    await send('ST,GS,1kg\r');
    const captured = connection.getSnapshot();
    vi.setSystemTime(Date.now() + 60000);
    await send('ST,GS,1kg\r');
    expect(connection.getSnapshot().status).toBe('stable');
    expect(connection.getSnapshot().validityId).toBeGreaterThan(captured.validityId);
  });

  it('opens only one port when Connect is clicked twice in the same turn', async () => {
    const { connection, port, serial } = serialFixture();
    await Promise.all([connection.connect(settings), connection.connect(settings)]);
    expect(serial.requestPort).toHaveBeenCalledOnce();
    expect(port.open).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(1);
  });

  it('does not resume a cancelled connection after old cleanup finishes', async () => {
    const { connection, port, serial } = serialFixture();
    await connection.connect(settings);
    let finishClose!: () => void;
    port.close.mockImplementationOnce(() => new Promise<void>(resolve => { finishClose = resolve; }));
    const reconnect = connection.connect(settings);
    await settle();
    const cancel = connection.disconnect();
    finishClose();
    await Promise.all([reconnect, cancel]);
    expect(connection.getSnapshot().status).toBe('disconnected');
    expect(serial.requestPort).toHaveBeenCalledOnce();
  });

  it('invalidates a capture even when the weight returns within one stream chunk', async () => {
    const { connection, send } = serialFixture();
    await connection.connect(settings);
    await send('ST,GS,1kg\r');
    const captured = connection.getSnapshot();
    await send('US,GS,1kg\rST,GS,1kg\r');
    expect(connection.getSnapshot().reading).toEqual(captured.reading);
    expect(connection.getSnapshot()).toHaveProperty('validityId');
    expect(connection.getSnapshot()).not.toHaveProperty('validityId', Reflect.get(captured, 'validityId'));
  });

  it('uses the configured serial parameters and decodes fragmented stable readings', async () => {
    const { connection, port, send } = serialFixture();
    await connection.connect({ ...settings, baudRate: 4800, dataBits: 7, parity: 'even', stopBits: 2 });
    expect(port.open).toHaveBeenCalledWith({ baudRate: 4800, dataBits: 7, parity: 'even', stopBits: 2, flowControl: 'none' });
    expect(connection.getSnapshot()).toMatchObject({ status: 'waiting', connected: true });
    await send('ST,GS,+001.');
    expect(connection.getSnapshot().reading).toBeNull();
    await send('250kg\r\n');
    expect(connection.getSnapshot()).toMatchObject({ status: 'stable', connected: true, reading: { kilograms: 1.25 } });
    expect(scaleReadingForSale(connection.getSnapshot(), 'g', false)).toEqual({ weight: 1250, net: false });
  });

  it('never uses unstable, zero, negative, overloaded, or unrecognised measurements for a sale', async () => {
    const { connection, send } = serialFixture();
    await connection.connect(settings);
    for (const frame of ['US,GS,1.25kg', 'ST,GS,0kg', 'ST,GS,-1kg', 'OL', 'ST,GS,1.2kg 600 720']) {
      await send(frame + '\r');
      expect(scaleReadingForSale(connection.getSnapshot(), 'kg', true)).toBeNull();
    }
  });

  it('requires operator confirmation when the protocol does not supply stability', async () => {
    const { connection, send } = serialFixture();
    await connection.connect({ ...settings, protocol: 'plain-ascii', unit: 'g', net: true });
    await send('1250\r');
    expect(connection.getSnapshot().status).toBe('unconfirmed');
    expect(scaleReadingForSale(connection.getSnapshot(), 'kg', false)).toBeNull();
    expect(scaleReadingForSale(connection.getSnapshot(), 'kg', true)).toEqual({ weight: 1.25, net: true });
  });

  it('rejects stale values both at the watchdog and immediately at submit time', async () => {
    const { connection, send } = serialFixture();
    await connection.connect(settings);
    await send('ST,NT,1kg\r');
    const previousSnapshot = connection.getSnapshot();
    expect(scaleReadingForSale(previousSnapshot, 'kg', false, Date.now() + 5001)).toBeNull();
    await vi.advanceTimersByTimeAsync(5500);
    expect(connection.getSnapshot()).toMatchObject({ status: 'stale', connected: true, reading: null });
    await send('ST,NT,2kg\r');
    expect(connection.getSnapshot()).toMatchObject({ status: 'stable', reading: { kilograms: 2 } });
  });

  it('detects unplugging and clears the previous reading', async () => {
    const { connection, port, send } = serialFixture();
    await connection.connect(settings);
    await send('ST,GS,1kg\r');
    port.dispatchEvent(new Event('disconnect'));
    expect(connection.getSnapshot()).toMatchObject({ status: 'disconnected', connected: false, reading: null });
    await settle();
    expect(port.close).toHaveBeenCalled();
    expect(connection.getSnapshot().reading).toBeNull();
  });

  it('detects a closed stream and supports explicit disconnect', async () => {
    const { connection, port, end } = serialFixture();
    await connection.connect(settings);
    await end();
    expect(connection.getSnapshot().connected).toBe(false);
    await connection.disconnect();
    expect(port.close).toHaveBeenCalled();
    expect(connection.getSnapshot().status).toBe('disconnected');
  });

  it('reconnects a single previously permitted Bluetooth serial device', async () => {
    const { connection, serial } = serialFixture();
    await connection.connect({ ...settings, transport: 'bluetooth-serial' }, true);
    expect(serial.getPorts).toHaveBeenCalledOnce();
    expect(serial.requestPort).not.toHaveBeenCalled();
    expect(connection.getSnapshot().deviceName).toContain('Bluetooth');
  });

  it('does not silently choose between multiple remembered devices', async () => {
    const { connection, serial, port } = serialFixture();
    serial.getPorts.mockResolvedValue([port, port]);
    await expect(connection.connect(settings, true)).rejects.toThrow('select the correct device');
    expect(port.open).not.toHaveBeenCalled();
  });

  it('reports denied permissions, unavailable APIs, and insecure contexts', async () => {
    const { connection, serial } = serialFixture();
    serial.requestPort.mockRejectedValue(new Error('Permission denied'));
    await expect(connection.connect(settings)).rejects.toThrow('Permission denied');
    expect(connection.getSnapshot()).toMatchObject({ status: 'error', reading: null });
    vi.stubGlobal('navigator', {});
    await expect(connection.connect(settings)).rejects.toThrow('unavailable');
    vi.stubGlobal('window', { isSecureContext: false });
    await expect(connection.connect(settings)).rejects.toThrow('HTTPS');
  });
});

describe('Bluetooth Low Energy scale connection', () => {
  it('subscribes to configured vendor text notifications and detects disconnection', async () => {
    const characteristic = Object.assign(new EventTarget(), { value: new DataView(new ArrayBuffer(0)), startNotifications: vi.fn().mockResolvedValue(undefined), stopNotifications: vi.fn().mockResolvedValue(undefined) });
    const getCharacteristic = vi.fn().mockResolvedValue(characteristic);
    const getPrimaryService = vi.fn().mockResolvedValue({ getCharacteristic });
    const device = Object.assign(new EventTarget(), { name: 'ADLER', gatt: { connect: vi.fn().mockResolvedValue({ getPrimaryService }), disconnect: vi.fn() } });
    const requestDevice = vi.fn().mockResolvedValue(device);
    vi.stubGlobal('navigator', { bluetooth: { requestDevice } });
    const connection = new ScaleConnection(); connections.push(connection);
    await expect(connection.connect({ ...settings, transport: 'bluetooth-ble' })).rejects.toThrow('UUIDs');
    await connection.connect({ ...settings, transport: 'bluetooth-ble', serviceUuid: 'vendor-service', characteristicUuid: 'vendor-weight' });
    expect(requestDevice).toHaveBeenCalledWith({ acceptAllDevices: true, optionalServices: ['vendor-service'] });
    expect(getCharacteristic).toHaveBeenCalledWith('vendor-weight');
    const fragment = new TextEncoder().encode('ST,NT,1.');
    characteristic.value = new DataView(fragment.buffer);
    characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
    expect(connection.getSnapshot().reading).toBeNull();
    const bytes = new TextEncoder().encode('250kg\r');
    characteristic.value = new DataView(bytes.buffer);
    characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
    expect(connection.getSnapshot()).toMatchObject({ status: 'stable', reading: { kilograms: 1.25, net: true } });
    device.dispatchEvent(new Event('gattserverdisconnected'));
    expect(connection.getSnapshot()).toMatchObject({ status: 'disconnected', reading: null });
    await connection.disconnect();
    expect(characteristic.stopNotifications).toHaveBeenCalled();
    expect(device.gatt.disconnect).toHaveBeenCalled();
    characteristic.startNotifications.mockImplementationOnce(async () => {
      const immediate = new TextEncoder().encode('ST,NT,3kg');
      characteristic.value = new DataView(immediate.buffer);
      characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
    });
    await connection.connect({ ...settings, transport: 'bluetooth-ble', serviceUuid: 'vendor-service', characteristicUuid: 'vendor-weight', bleFraming: 'notification' });
    expect(connection.getSnapshot()).toMatchObject({ status: 'stable', reading: { kilograms: 3 } });
    const complete = new TextEncoder().encode('ST,NT,2kg');
    characteristic.value = new DataView(complete.buffer);
    characteristic.dispatchEvent(new Event('characteristicvaluechanged'));
    expect(connection.getSnapshot()).toMatchObject({ status: 'stable', reading: { kilograms: 2 } });
    characteristic.stopNotifications.mockImplementationOnce(() => new Promise(() => undefined));
    await connection.disconnect();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('Ethernet connector client', () => {
  it('pairs only with the matching business/counter and sends its token in a header, never a URL', async () => {
    const access = { approvedForSales: true, expiresAt: Date.now() + 30000, deadline: performance.now() + 30000, businessId: '22000000-0000-4000-8000-000000000001', counterId: '32000000-0000-4000-8000-000000000001', bridgeToken: 'A'.repeat(43) };
    const data = { service: 'jay-pos-scale-bridge', connected: true, businessId: access.businessId, counterId: access.counterId, sessionId: 'paired-session', revision: 1, sequence: 1, frame: 'ST,GS,1kg', ageMs: 0 };
    const fetch = vi.fn().mockImplementation(async () => new Response(JSON.stringify(data)));
    vi.stubGlobal('fetch', fetch);
    const connection = new ScaleConnection(true); connections.push(connection);
    await connection.connect({ ...settings, transport: 'ethernet' }, false, access);
    expect(fetch.mock.calls[0][0]).toBe('http://127.0.0.1:17860/status');
    expect(fetch.mock.calls[0][1]).toMatchObject({ redirect: 'error', credentials: 'omit', headers: { Authorization: 'Bearer ' + access.bridgeToken } });
    expect(localStorage.setItem).not.toHaveBeenCalled();
    data.businessId = 'different-business';
    await vi.advanceTimersByTimeAsync(500);
    expect(connection.getSnapshot()).toMatchObject({ connected: false, reading: null });
    expect(connection.getSnapshot().message).toContain('different business');
  });

  it('invalidates captures for intermediate TCP changes and reconnects hidden between polls', async () => {
    const data = { service: 'jay-pos-scale-bridge', connected: true, sessionId: 'first-session', revision: 1, sequence: 1, frame: 'ST,GS,1kg', ageMs: 0 };
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify(data))));
    const connection = new ScaleConnection(); connections.push(connection);
    await connection.connect({ ...settings, transport: 'ethernet' });
    const captured = connection.getSnapshot();
    data.revision += 2; data.sequence += 2;
    await vi.advanceTimersByTimeAsync(500);
    expect(connection.getSnapshot().reading).toEqual(captured.reading);
    expect(connection.getSnapshot().validityId).toBeGreaterThan(captured.validityId);
    const previousConnection = connection.getSnapshot().connectionId;
    data.sessionId = 'restarted-session';
    await vi.advanceTimersByTimeAsync(500);
    expect(connection.getSnapshot().connectionId).toBeGreaterThan(previousConnection);
    expect(vi.getTimerCount()).toBe(2);
    await connection.disconnect();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not hide response latency when calculating measurement age', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => {
      await new Promise(resolve => setTimeout(resolve, 2500));
      return new Response(JSON.stringify({ service: 'jay-pos-scale-bridge', connected: true, sessionId: 'scale-session', revision: 1, sequence: 1, frame: 'ST,GS,1kg', ageMs: 4000 }));
    }));
    const connection = new ScaleConnection(); connections.push(connection);
    const attempt = connection.connect({ ...settings, transport: 'ethernet' });
    await settle();
    await vi.advanceTimersByTimeAsync(2500);
    await attempt;
    expect(connection.getSnapshot().status).toBe('stale');
  });

  it('keeps recovering through 100 Ethernet outages without growing its polling timers', async () => {
    const data = { service: 'jay-pos-scale-bridge', connected: true, sessionId: 'scale-session', revision: 1, sequence: 1, frame: 'ST,GS,1kg', ageMs: 0 };
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify(data))));
    const connection = new ScaleConnection(); connections.push(connection);
    await connection.connect({ ...settings, transport: 'ethernet' });
    for (let outage = 0; outage < 100; outage += 1) {
      data.connected = false;
      await vi.advanceTimersByTimeAsync(500);
      expect(connection.getSnapshot().reading).toBeNull();
      expect(vi.getTimerCount()).toBe(1);
      data.connected = true; data.sequence += 1; data.revision += 1;
      await vi.advanceTimersByTimeAsync(500);
      expect(connection.getSnapshot().status).toBe('stable');
      expect(vi.getTimerCount()).toBe(2);
    }
  });

  it('rejects old connector versions and malformed ages rather than keeping the previous measurement', async () => {
    const data = { service: 'jay-pos-scale-bridge', connected: true, sessionId: 'scale-session', revision: 1, sequence: 1, frame: 'ST,GS,1kg', ageMs: 0 };
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify(data))));
    const connection = new ScaleConnection(); connections.push(connection);
    await connection.connect({ ...settings, transport: 'ethernet' });
    data.ageMs = -1;
    await vi.advanceTimersByTimeAsync(500);
    expect(connection.getSnapshot()).toMatchObject({ connected: false, reading: null });
    expect(connection.getSnapshot().message).toContain('outdated');
  });

  it('polls the local connector without making an old frame fresh again', async () => {
    const fetch = vi.fn().mockImplementation(async () => new Response(JSON.stringify({ service: 'jay-pos-scale-bridge', connected: true, sessionId: 'scale-session', revision: 1, sequence: 1, frame: 'ST,GS,1.25kg', ageMs: 0 })));
    vi.stubGlobal('fetch', fetch);
    const connection = new ScaleConnection(); connections.push(connection);
    await connection.connect({ ...settings, transport: 'ethernet' });
    expect(connection.getSnapshot().status).toBe('stable');
    await vi.advanceTimersByTimeAsync(6000);
    expect(fetch.mock.calls.length).toBeGreaterThan(2);
    expect(connection.getSnapshot()).toMatchObject({ status: 'stale', reading: null });
    fetch.mockImplementation(async () => new Response(JSON.stringify({ service: 'jay-pos-scale-bridge', connected: false })));
    await vi.advanceTimersByTimeAsync(500);
    expect(connection.getSnapshot()).toMatchObject({ status: 'disconnected', connected: false, reading: null });
    fetch.mockImplementation(async () => new Response(JSON.stringify({ service: 'jay-pos-scale-bridge', connected: true, sessionId: 'scale-session', revision: 2, sequence: 2, frame: 'ST,NT,2kg', ageMs: 0 })));
    await vi.advanceTimersByTimeAsync(500);
    expect(connection.getSnapshot()).toMatchObject({ status: 'stable', reading: { kilograms: 2, net: true } });
  });

  it('reports an unavailable bridge and never connects to a remote arbitrary address', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('Offline')));
    const connection = new ScaleConnection(); connections.push(connection);
    await expect(connection.connect({ ...settings, transport: 'ethernet' })).rejects.toThrow('local Ethernet connector');
    expect(() => validateScaleSettings({ ...settings, bridgeUrl: 'http://192.168.1.20' })).toThrow('this computer');
  });

  it('ignores a previously received frame that the connector says is old', async () => {
    vi.stubGlobal('fetch', vi.fn().mockImplementation(async () => new Response(JSON.stringify({ service: 'jay-pos-scale-bridge', connected: true, sessionId: 'scale-session', revision: 1, sequence: 1, frame: 'ST,GS,1kg', ageMs: 20000 }))));
    const connection = new ScaleConnection(); connections.push(connection);
    await connection.connect({ ...settings, transport: 'ethernet' });
    expect(connection.getSnapshot()).toMatchObject({ status: 'stale', reading: null });
  });
});

describe('scale settings', () => {
  it('recovers from invalid or unavailable local settings', () => {
    vi.mocked(localStorage.getItem).mockReturnValue('{bad json');
    expect(loadScaleSettings()).toEqual(defaultScaleSettings);
    vi.mocked(localStorage.getItem).mockReturnValue(JSON.stringify({ timeoutSeconds: -10 }));
    expect(loadScaleSettings()).toEqual(defaultScaleSettings);
    expect(() => validateScaleSettings({ ...settings, baudRate: 12345 })).toThrow('communication settings');
  });
});
