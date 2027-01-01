import { parseScaleFrame, ScaleFrameBuffer, weightInUnit } from './scaleProtocol';
import type { ScaleProtocol, ScaleReading, ScaleUnit } from './scaleProtocol';

export type ScaleTransport = 'serial' | 'bluetooth-serial' | 'bluetooth-ble' | 'ethernet';
export type ScaleStatus = 'disconnected' | 'connecting' | 'waiting' | 'stable' | 'unstable' | 'unconfirmed' | 'overload' | 'invalid' | 'stale' | 'error';
export interface ScaleSettings {
  transport: ScaleTransport;
  baudRate: number;
  dataBits: 7 | 8;
  stopBits: 1 | 2;
  parity: 'none' | 'even' | 'odd';
  protocol: ScaleProtocol;
  unit: ScaleUnit;
  net: boolean;
  timeoutSeconds: number;
  bridgeUrl: string;
  serviceUuid: string;
  characteristicUuid: string;
  bleFraming: 'delimited' | 'notification';
}
export interface ScaleSnapshot {
  approvedForSales: boolean;
  authorizationExpiresAt: number;
  authorizationDeadline: number;
  status: ScaleStatus;
  connected: boolean;
  deviceName: string;
  message: string;
  reading: ScaleReading | null;
  receivedAt: number;
  receivedMonotonic: number;
  sequence: number;
  connectionId: number;
  validityId: number;
}

interface SerialPortLike extends EventTarget {
  readable: ReadableStream<Uint8Array> | null;
  connected?: boolean;
  open: (options: { baudRate: number; dataBits: number; stopBits: number; parity: string; flowControl: string }) => Promise<void>;
  close: () => Promise<void>;
}
interface SerialApi extends EventTarget {
  requestPort: () => Promise<SerialPortLike>;
  getPorts: () => Promise<SerialPortLike[]>;
}
interface BleCharacteristic extends EventTarget {
  value?: DataView;
  startNotifications: () => Promise<BleCharacteristic>;
  stopNotifications: () => Promise<BleCharacteristic>;
}
interface BleDevice extends EventTarget {
  name?: string;
  gatt?: {
    connect: () => Promise<{ getPrimaryService: (uuid: string) => Promise<{ getCharacteristic: (uuid: string) => Promise<BleCharacteristic> }> }>;
    disconnect: () => void;
  };
}
type ScaleNavigator = Navigator & {
  serial?: SerialApi;
  bluetooth?: { requestDevice: (options: { acceptAllDevices: boolean; optionalServices: string[] }) => Promise<BleDevice> };
};

const settingsKey = 'jay-pos:scale-settings';
export const defaultScaleSettings: ScaleSettings = {
  transport: 'serial', baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none',
  protocol: 'status-ascii', unit: 'kg', net: false, timeoutSeconds: 5,
  bridgeUrl: 'http://127.0.0.1:17860', serviceUuid: '', characteristicUuid: '', bleFraming: 'delimited',
};
const disconnected: ScaleSnapshot = { approvedForSales: false, authorizationExpiresAt: 0, authorizationDeadline: 0, status: 'disconnected', connected: false, deviceName: '', message: '', reading: null, receivedAt: 0, receivedMonotonic: 0, sequence: 0, connectionId: 0, validityId: 0 };
export interface ScaleAccess { approvedForSales: boolean; expiresAt: number; deadline: number; bridgeToken?: string; businessId: string; counterId: string }

async function withDeadline<Result>(operation: Promise<Result>, milliseconds = 10000): Promise<Result> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([operation, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Scale operation timed out. Check the device and reconnect.')), milliseconds); })]);
  } finally { clearTimeout(timer); }
}

export function loadScaleSettings(): ScaleSettings {
  try {
    const stored = JSON.parse(localStorage.getItem(settingsKey) || '{}');
    const settings = { ...defaultScaleSettings, ...stored };
    validateScaleSettings(settings);
    return settings;
  } catch {
    return { ...defaultScaleSettings };
  }
}

export function validateScaleSettings(settings: ScaleSettings) {
  if (!['serial', 'bluetooth-serial', 'bluetooth-ble', 'ethernet'].includes(settings.transport)
    || ![1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].includes(settings.baudRate)
    || ![7, 8].includes(settings.dataBits) || ![1, 2].includes(settings.stopBits)
    || !['none', 'even', 'odd'].includes(settings.parity)
    || !['status-ascii', 'plain-ascii'].includes(settings.protocol)
    || !['kg', 'g', 'lb', 'oz'].includes(settings.unit) || typeof settings.net !== 'boolean'
    || !['delimited', 'notification'].includes(settings.bleFraming)
    || !Number.isFinite(settings.timeoutSeconds) || settings.timeoutSeconds < 2 || settings.timeoutSeconds > 60) {
    throw new Error('Check the scale communication settings. Reading timeout must be between 2 and 60 seconds.');
  }
  const bridge = new URL(settings.bridgeUrl);
  if (!['http:', 'https:'].includes(bridge.protocol) || bridge.username || bridge.password || !['127.0.0.1', 'localhost', '[::1]'].includes(bridge.hostname)) {
    throw new Error('The Ethernet connector must run on this computer at localhost or 127.0.0.1.');
  }
  if (typeof settings.serviceUuid !== 'string' || typeof settings.characteristicUuid !== 'string') throw new Error('Check the Bluetooth service settings.');
}

export function scaleReadingForSale(snapshot: ScaleSnapshot, unit: string, confirmed: boolean, now = Date.now(), timeoutSeconds = 5) {
  if (!snapshot.approvedForSales || now >= snapshot.authorizationExpiresAt || performance.now() >= snapshot.authorizationDeadline
    || !snapshot.connected || !snapshot.reading || !['stable', 'unconfirmed'].includes(snapshot.status)
    || now - snapshot.receivedAt > timeoutSeconds * 1000 || snapshot.receivedAt > now
    || performance.now() - snapshot.receivedMonotonic > timeoutSeconds * 1000 || snapshot.receivedMonotonic > performance.now()
    || snapshot.reading.stable === false || (snapshot.reading.stable === null && !confirmed)) return null;
  const weight = weightInUnit(snapshot.reading.kilograms, unit);
  return weight !== null && weight > 0 ? { weight, net: snapshot.reading.net } : null;
}

export class ScaleConnection {
  constructor(private requireAuthorization = false) {}
  private snapshot: ScaleSnapshot = { ...disconnected };
  private settings = { ...defaultScaleSettings };
  private listeners = new Set<() => void>();
  private cleanup: (() => Promise<void>) | null = null;
  private cleanupPending: Promise<void> = Promise.resolve();
  private generation = 0;
  private watchdog: ReturnType<typeof setInterval> | null = null;
  private connectedAt = 0;
  private connectedMonotonic = 0;
  private connectionCounter = 0;
  private selectedSerial: { businessId: string; counterId: string; port: SerialPortLike } | null = null;

  getSnapshot = () => this.snapshot;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  getSettings = () => ({ ...this.settings });
  clearDeviceSelection = () => { this.selectedSerial = null; };
  renewAuthorization = (approvedForSales: boolean, expiresAt: number, deadline: number) => {
    this.publish({ approvedForSales, authorizationExpiresAt: expiresAt, authorizationDeadline: deadline });
    this.checkFreshness();
  };

  private publish(update: Partial<ScaleSnapshot>) {
    const previous = this.snapshot;
    const next = { ...previous, ...update };
    if (next.status !== previous.status || next.connected !== previous.connected || next.connectionId !== previous.connectionId
      || next.approvedForSales !== previous.approvedForSales
      || next.reading?.kilograms !== previous.reading?.kilograms || next.reading?.net !== previous.reading?.net) {
      next.validityId = previous.validityId + 1;
    }
    this.snapshot = next;
    this.listeners.forEach(listener => listener());
  }

  private acceptFrame(frame: string, receivedAt = Date.now()) {
    if (!this.snapshot.connected) return;
    this.checkFreshness();
    const result = parseScaleFrame(frame, this.settings.protocol, this.settings.unit, this.settings.net);
    const sequence = this.snapshot.sequence + 1;
    if (!result.reading) {
      this.publish({ status: result.issue, reading: null, receivedAt: 0, sequence, message: result.issue === 'overload' ? 'Scale overload or underload. Check the platform.' : 'Unrecognised scale output. Check the output format and communication settings.' });
      return;
    }
    this.publish({ status: result.reading.stable === true ? 'stable' : result.reading.stable === false ? 'unstable' : 'unconfirmed', reading: result.reading, receivedAt, receivedMonotonic: performance.now() - Math.max(0, Date.now() - receivedAt), sequence, message: '' });
    this.checkFreshness();
  }

  checkFreshness = (now = Date.now()) => {
    if (!this.snapshot.connected) return;
    if (now >= this.snapshot.authorizationExpiresAt || performance.now() >= this.snapshot.authorizationDeadline) {
      this.lostConnection(this.generation, 'Counter authorisation expired. Check your network and reconnect.', true);
      return;
    }
    const lastData = this.snapshot.receivedAt || this.connectedAt;
    const lastMonotonic = this.snapshot.receivedAt ? this.snapshot.receivedMonotonic : this.connectedMonotonic;
    if ((now < lastData || now - lastData > this.settings.timeoutSeconds * 1000 || performance.now() - lastMonotonic > this.settings.timeoutSeconds * 1000) && this.snapshot.status !== 'stale') {
      this.publish({ status: 'stale', reading: null, message: 'No fresh weight received. Check scale power, cable, range, and output mode.' });
    }
  };

  private markConnected(deviceName: string) {
    if (this.watchdog) clearInterval(this.watchdog);
    this.connectedAt = Date.now();
    this.connectedMonotonic = performance.now();
    this.publish({ connected: true, status: 'waiting', deviceName, message: '', reading: null, receivedAt: 0, receivedMonotonic: 0, connectionId: ++this.connectionCounter });
    this.watchdog = setInterval(() => this.checkFreshness(), 500);
  }

  private lostConnection(generation: number, message: string, release = false) {
    if (generation !== this.generation) return;
    if (release) {
      void this.disconnect();
      this.publish({ message });
      return;
    }
    this.publish({ connected: false, status: 'disconnected', reading: null, receivedAt: 0, message });
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
  }

  disconnect = async () => {
    this.generation += 1;
    if (this.watchdog) clearInterval(this.watchdog);
    this.watchdog = null;
    const cleanup = this.cleanup;
    this.cleanup = null;
    this.publish({ ...disconnected, validityId: this.snapshot.validityId + 1, sequence: this.snapshot.sequence + 1 });
    this.cleanupPending = Promise.all([this.cleanupPending, cleanup?.().catch(() => undefined)]).then(() => undefined);
    await this.cleanupPending;
  };

  connect = async (settings: ScaleSettings, remembered = false, access?: ScaleAccess) => {
    if (this.snapshot.status === 'connecting') return;
    validateScaleSettings(settings);
    if (this.requireAuthorization && (!access || Date.now() >= access.expiresAt || performance.now() >= access.deadline)) throw new Error('Choose an authorised business counter first.');
    const releasing = this.disconnect();
    const generation = this.generation;
    this.settings = { ...settings };
    this.publish({ status: 'connecting', message: '', approvedForSales: access?.approvedForSales ?? !this.requireAuthorization, authorizationExpiresAt: access?.expiresAt ?? Infinity, authorizationDeadline: access?.deadline ?? Infinity });
    try {
      await releasing;
      if (generation !== this.generation) return;
      if (!window.isSecureContext) throw new Error('Open Jay POS using HTTPS or localhost to connect a scale.');
      if (settings.transport === 'ethernet') await this.connectEthernet(generation, access);
      else if (settings.transport === 'bluetooth-ble') await this.connectBle(generation);
      else await this.connectSerial(generation, remembered, access);
      if (generation !== this.generation) return;
      if (!this.requireAuthorization) { try { localStorage.setItem(settingsKey, JSON.stringify(settings)); } catch { return; } }
    } catch (error) {
      if (generation !== this.generation) return;
      const releasing = this.disconnect();
      const failedGeneration = this.generation;
      await releasing;
      if (failedGeneration !== this.generation) return;
      const message = error instanceof Error ? error.message : 'Could not connect to the scale.';
      this.publish({ status: 'error', message });
      throw error;
    }
  };

  private async connectSerial(generation: number, remembered: boolean, access?: ScaleAccess) {
    const serial = (navigator as ScaleNavigator).serial;
    if (!serial) throw new Error('Serial access is unavailable in this browser. Use a supported desktop Chrome/Brave browser. Pair Bluetooth Classic in the computer settings first.');
    const ports = remembered ? await serial.getPorts() : [];
    const selected = access && this.selectedSerial?.businessId === access.businessId && this.selectedSerial.counterId === access.counterId ? this.selectedSerial.port : null;
    if (remembered && ((access && (!selected || !ports.includes(selected))) || (!access && ports.length !== 1))) throw new Error('Choose Connect scale to select the correct device for this counter and account.');
    const port = remembered ? selected || ports[0] : await serial.requestPort();
    if (generation !== this.generation) return;
    await withDeadline(port.open({ baudRate: this.settings.baudRate, dataBits: this.settings.dataBits, stopBits: this.settings.stopBits, parity: this.settings.parity, flowControl: 'none' }).then(async () => {
      if (generation !== this.generation) await withDeadline(port.close(), 1500).catch(() => undefined);
    }));
    if (generation !== this.generation) return;
    if (access) this.selectedSerial = { businessId: access.businessId, counterId: access.counterId, port };
    let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
    const onDisconnect = () => this.lostConnection(generation, 'Scale disconnected. Reconnect when it is available.', true);
    port.addEventListener('disconnect', onDisconnect);
    serial.addEventListener('disconnect', onSerialDisconnect);
    function onSerialDisconnect(event: Event) {
      if (event.target === port || (event as Event & { port?: SerialPortLike }).port === port) onDisconnect();
    }
    this.cleanup = async () => {
      port.removeEventListener('disconnect', onDisconnect);
      serial.removeEventListener('disconnect', onSerialDisconnect);
      if (reader) await withDeadline(reader.cancel(), 1500).catch(() => undefined);
      try { reader?.releaseLock(); } catch { reader = null; }
      await withDeadline(port.close(), 1500).catch(() => undefined);
    };
    if (!port.readable) throw new Error('This port does not provide a readable weight stream.');
    reader = port.readable.getReader();
    this.markConnected(this.settings.transport === 'bluetooth-serial' ? 'Bluetooth serial scale' : 'RS-232 scale');
    let buffer = new ScaleFrameBuffer();
    let decoder = new TextDecoder();
    const read = async () => {
      let input = port.readable;
      let consecutiveErrors = 0;
      while (generation === this.generation && reader) {
        const activeReader = reader;
        try {
          while (generation === this.generation) {
            const { value, done } = await activeReader.read();
            if (generation !== this.generation) return;
            if (done) {
              this.lostConnection(generation, 'Scale data stream closed. Reconnect the device.', true);
              return;
            }
            for (const frame of buffer.push(decoder.decode(value, { stream: true }))) {
              this.acceptFrame(frame);
              if (this.snapshot.reading) consecutiveErrors = 0;
            }
          }
        } catch {
          if (generation !== this.generation) return;
        } finally {
          try { activeReader.releaseLock(); } catch { reader = null; }
          if (reader === activeReader) reader = null;
        }
        if (generation !== this.generation) return;
        const next = port.readable;
        consecutiveErrors += 1;
        if (!next || next === input || consecutiveErrors > 3) {
          this.lostConnection(generation, 'Scale communication was interrupted. Check the cable or Bluetooth connection.', true);
          return;
        }
        this.publish({ status: 'invalid', reading: null, receivedAt: 0, message: 'Recovering from a serial communication error. Waiting for a complete new weight.' });
        buffer = new ScaleFrameBuffer(true);
        decoder = new TextDecoder();
        input = next;
        try { reader = next.getReader(); } catch {
          this.lostConnection(generation, 'Could not resume scale readings. Reconnect the device.', true);
          return;
        }
      }
    };
    void read();
  }

  private async connectBle(generation: number) {
    const bluetooth = (navigator as ScaleNavigator).bluetooth;
    if (!bluetooth) throw new Error('Bluetooth Low Energy access is unavailable. For paired Bluetooth Classic, choose Bluetooth serial instead.');
    const { serviceUuid, characteristicUuid } = this.settings;
    if (!serviceUuid.trim() || !characteristicUuid.trim()) throw new Error('Enter the manufacturer’s Bluetooth service and weight characteristic UUIDs.');
    const device = await bluetooth.requestDevice({ acceptAllDevices: true, optionalServices: [serviceUuid.trim()] });
    if (generation !== this.generation) return;
    if (!device.gatt) throw new Error('This device does not expose Bluetooth Low Energy services. Try Bluetooth serial.');
    let characteristic: BleCharacteristic | null = null;
    let ready = false;
    let pendingReading: { frame: string; receivedAt: number } | null = null;
    const onDisconnect = () => this.lostConnection(generation, 'Bluetooth scale disconnected or moved out of range.', true);
    const buffer = new ScaleFrameBuffer();
    const onReading = () => {
      if (generation !== this.generation || !characteristic?.value) return;
      const packet = new TextDecoder().decode(characteristic.value);
      for (const frame of buffer.push(this.settings.bleFraming === 'notification' ? packet + '\r' : packet)) {
        if (ready) this.acceptFrame(frame);
        else pendingReading = { frame, receivedAt: Date.now() };
      }
    };
    device.addEventListener('gattserverdisconnected', onDisconnect);
    this.cleanup = async () => {
      device.removeEventListener('gattserverdisconnected', onDisconnect);
      characteristic?.removeEventListener('characteristicvaluechanged', onReading);
      void characteristic?.stopNotifications().catch(() => undefined);
      device.gatt?.disconnect();
    };
    const server = await withDeadline(device.gatt.connect().then(server => {
      if (generation !== this.generation) device.gatt?.disconnect();
      return server;
    }));
    if (generation !== this.generation) { device.gatt.disconnect(); return; }
    const service = await withDeadline(server.getPrimaryService(serviceUuid.trim()));
    if (generation !== this.generation) return;
    characteristic = await withDeadline(service.getCharacteristic(characteristicUuid.trim()));
    if (generation !== this.generation) { device.gatt.disconnect(); return; }
    characteristic.addEventListener('characteristicvaluechanged', onReading);
    await withDeadline(characteristic.startNotifications());
    if (generation !== this.generation) { device.gatt.disconnect(); return; }
    this.markConnected(device.name || 'Bluetooth Low Energy scale');
    ready = true;
    const initialReading = pendingReading as { frame: string; receivedAt: number } | null;
    if (initialReading) this.acceptFrame(initialReading.frame, initialReading.receivedAt);
    pendingReading = null;
  }

  private async connectEthernet(generation: number, access?: ScaleAccess) {
    if (access && !/^[A-Za-z0-9_-]{43,128}$/.test(access.bridgeToken || '')) throw new Error('Enter the connector pairing token supplied by the installer. It is used only for this session.');
    const baseUrl = this.settings.bridgeUrl.replace(/\/$/, '');
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let controller: AbortController | null = null;
    let lastFrame = -1;
    let lastRevision = -1;
    let lastSession = '';
    this.cleanup = async () => { stopped = true; if (timer) clearTimeout(timer); controller?.abort(); };
    const poll = async (initial = false) => {
      if (stopped || generation !== this.generation) return;
      controller = new AbortController();
      const requestedAt = Date.now();
      const timeout = setTimeout(() => controller?.abort(), 3000);
      try {
        const response = await fetch(`${baseUrl}/status`, { signal: controller.signal, cache: 'no-store', credentials: 'omit', redirect: 'error', headers: access ? { Authorization: `Bearer ${access.bridgeToken}` } : undefined });
        if (!response.ok) throw new Error('The local scale connector rejected the request. Check its allowed website origins.');
        const data = await response.json();
        if (stopped || generation !== this.generation) return;
        if (data.service !== 'jay-pos-scale-bridge' || typeof data.connected !== 'boolean') throw new Error('This address is not a Jay POS scale connector.');
        if (access && (data.businessId !== access.businessId || data.counterId !== access.counterId)) throw new Error('Connector belongs to a different business or counter. Ask the installer to correct its binding.');
        if (data.connected) {
          if (!Number.isSafeInteger(data.sequence) || data.sequence < 0 || !Number.isSafeInteger(data.revision) || data.revision < 0
            || typeof data.sessionId !== 'string' || !data.sessionId || data.sessionId.length > 128
            || typeof data.frame !== 'string' || data.frame.length > 4096
            || (data.frame && (typeof data.ageMs !== 'number' || !Number.isFinite(data.ageMs) || data.ageMs < 0))) {
            throw new Error('Invalid or outdated connector response. Restart the updated Jay POS scale connector.');
          }
          if (!this.snapshot.connected || lastSession !== data.sessionId || data.sequence < lastFrame) {
            this.markConnected('Ethernet scale'); lastFrame = -1; lastRevision = -1; lastSession = data.sessionId;
          }
          if (lastRevision !== -1 && data.revision !== lastRevision) this.publish({ validityId: this.snapshot.validityId + 1 });
          lastRevision = data.revision;
          if (!data.frame && this.snapshot.reading) this.publish({ status: 'waiting', reading: null, receivedAt: 0, message: 'Waiting for a new weight from the scale.' });
          if (data.sequence !== lastFrame && data.frame) {
            lastFrame = data.sequence;
            this.acceptFrame(data.frame, Math.min(requestedAt, Date.now()) - data.ageMs);
          }
          this.checkFreshness();
        } else {
          this.lostConnection(generation, 'Ethernet connector is running, but the scale is disconnected. Check its IP address, TCP port, and power.');
        }
      } catch (error) {
        if (stopped || generation !== this.generation) return;
        if (initial) throw new Error('Could not reach the local Ethernet connector. Start it on this computer and allow local-network access in your browser.');
        this.lostConnection(generation, error instanceof Error ? error.message : 'Local Ethernet connector unavailable.');
      } finally {
        clearTimeout(timeout);
        if (!stopped && generation === this.generation) timer = setTimeout(() => void poll(), 500);
      }
    };
    await poll(true);
  }
}

export const scaleConnection = new ScaleConnection(true);
