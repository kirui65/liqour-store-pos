import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ScaleConnection, defaultScaleSettings, scaleReadingForSale } from './scaleConnection';
import { ScaleCounterSession } from './scaleCounterSession';
import type { ScaleCounter } from './scaleProfiles';

vi.mock('./scaleProfiles', () => ({ scaleProfilesService: { lease: vi.fn() } }));
const counter: ScaleCounter = { id: '32000000-0000-4000-8000-000000000001', businessId: '22000000-0000-4000-8000-000000000001', counterName: 'Counter 1', modelKey: 'custom', modelName: 'Example model', settings: { ...defaultScaleSettings }, enabled: true, version: 1, verifiedAt: '2027-01-01T00:00:00Z' };
const userId = '12000000-0000-4000-8000-000000000001';
const sessions: ScaleCounterSession[] = [];
const settle = async () => { for (let turn = 0; turn < 20; turn += 1) await Promise.resolve(); };
function fixture() {
  let output!: ReadableStreamDefaultController<Uint8Array>;
  const port = Object.assign(new EventTarget(), { readable: new ReadableStream<Uint8Array>({ start(controller) { output = controller; } }), open: vi.fn().mockResolvedValue(undefined), close: vi.fn().mockResolvedValue(undefined) });
  const serial = Object.assign(new EventTarget(), { requestPort: vi.fn().mockResolvedValue(port), getPorts: vi.fn().mockResolvedValue([port]) });
  vi.stubGlobal('navigator', { serial });
  const connection = new ScaleConnection(true);
  const profiles = { lease: vi.fn().mockResolvedValue(undefined) };
  const session = new ScaleCounterSession(connection, profiles);
  sessions.push(session);
  session.setAccount(userId, counter.businessId);
  return { session, connection, profiles, serial, port, send: async (frame: string) => { output.enqueue(new TextEncoder().encode(frame + '\r')); await settle(); } };
}
beforeEach(() => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2027-01-01T12:00:00Z'));
  vi.stubGlobal('window', { isSecureContext: true });
  vi.stubGlobal('localStorage', { setItem: vi.fn(), getItem: vi.fn() });
});
afterEach(async () => { await Promise.all(sessions.splice(0).map(session => session.stop())); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('authorised counter sessions', () => {
  it('requires a matching business account and server lease before opening hardware', async () => {
    const { session, profiles, serial } = fixture();
    await expect(session.start({ ...counter, businessId: 'another-business' }, userId)).rejects.toThrow('active account');
    profiles.lease.mockRejectedValueOnce(new Error('Counter busy'));
    await expect(session.start(counter, userId)).rejects.toThrow('Counter busy');
    expect(serial.requestPort).not.toHaveBeenCalled();
  });
  it('uses approved settings, refreshes the lease and stores no settings or tokens locally', async () => {
    const { session, connection, profiles, send } = fixture();
    await session.start(counter, userId);
    await send('ST,GS,1kg');
    expect(scaleReadingForSale(connection.getSnapshot(), 'kg', false)).toEqual({ weight: 1, net: false });
    expect(localStorage.setItem).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(10000);
    expect(profiles.lease).toHaveBeenCalledTimes(2);
    expect(connection.getSnapshot().approvedForSales).toBe(true);
    await session.stop();
    expect(profiles.lease).toHaveBeenLastCalledWith(counter, expect.any(String), true);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('allows manager diagnostics without permitting scale sales before installation checks', async () => {
    const { session, connection, send } = fixture();
    await session.start({ ...counter, verifiedAt: null }, userId);
    await send('ST,GS,1kg');
    expect(connection.getSnapshot().status).toBe('stable');
    expect(scaleReadingForSale(connection.getSnapshot(), 'kg', true)).toBeNull();
  });
  it('disconnects and invalidates weight immediately on account/business changes', async () => {
    const { session, connection, send } = fixture();
    await session.start(counter, userId);
    await send('ST,GS,1kg');
    session.setAccount('another-user', 'another-business');
    expect(connection.getSnapshot()).toMatchObject({ connected: false, reading: null, approvedForSales: false });
    await settle();
    expect(vi.getTimerCount()).toBe(0);
  });
  it('cancels an in-flight lease acquisition and releases its late response without touching hardware', async () => {
    const { session, profiles, serial } = fixture();
    let grant!: () => void;
    profiles.lease.mockImplementationOnce(() => new Promise<void>(resolve => { grant = resolve; }));
    const start = session.start(counter, userId);
    await settle();
    await session.stop();
    grant(); await start;
    expect(serial.requestPort).not.toHaveBeenCalled();
    expect(profiles.lease).toHaveBeenLastCalledWith(counter, expect.any(String), true);
    expect(vi.getTimerCount()).toBe(0);
  });
  it('fails closed when renewal is denied after a configuration or permission change', async () => {
    const { session, profiles, connection, send } = fixture();
    await session.start(counter, userId);
    await send('ST,GS,1kg');
    profiles.lease.mockRejectedValueOnce(new Error('Counter revision changed'));
    await vi.advanceTimersByTimeAsync(10000);
    expect(connection.getSnapshot()).toMatchObject({ connected: false, reading: null });
    expect(vi.getTimerCount()).toBe(0);
  });
  it('expires authorisation when a request hangs, even while fresh scale readings continue', async () => {
    const { session, profiles, connection, send } = fixture();
    await session.start(counter, userId);
    profiles.lease.mockImplementationOnce(() => new Promise(() => undefined));
    for (let second = 0; second < 31; second += 1) {
      await vi.advanceTimersByTimeAsync(1000);
      if (connection.getSnapshot().connected) await send('ST,GS,1kg');
    }
    expect(connection.getSnapshot()).toMatchObject({ connected: false, reading: null });
    expect(vi.getTimerCount()).toBe(0);
  });
  it('refuses unscoped access to the production connection class', async () => {
    const { connection, serial } = fixture();
    await expect(connection.connect(defaultScaleSettings)).rejects.toThrow('authorised business counter');
    expect(serial.requestPort).not.toHaveBeenCalled();
  });
  it('never silently reuses a website-permitted serial port for a different counter', async () => {
    const { session, serial } = fixture();
    await session.start(counter, userId);
    await session.stop();
    await expect(session.start({ ...counter, id: '32000000-0000-4000-8000-000000000002' }, userId, true)).rejects.toThrow('correct device for this counter');
    expect(serial.requestPort).toHaveBeenCalledOnce();
  });
  it('serialises lease release before attempting to reacquire the same counter', async () => {
    const { session, profiles, serial } = fixture();
    await session.start(counter, userId);
    let released!: () => void;
    profiles.lease.mockImplementationOnce(() => new Promise<void>(resolve => { released = resolve; }));
    const stopping = session.stop();
    const restarting = session.start(counter, userId);
    await settle();
    expect(profiles.lease).toHaveBeenCalledTimes(2);
    expect(serial.requestPort).toHaveBeenCalledOnce();
    released();
    await Promise.all([stopping, restarting]);
    expect(serial.requestPort).toHaveBeenCalledTimes(2);
  });
});
