import { beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultScaleSettings } from './scaleConnection';
import { loadCounterSelection, parseScaleCounter, saveCounterSelection, scaleAdapters, scaleModels, scaleProfilesService, validateCounterSettings } from './scaleProfiles';

const database = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('./supabase', () => ({ supabase: database }));
const businessId = '22000000-0000-4000-8000-000000000001';
const otherBusinessId = '22000000-0000-4000-8000-000000000002';
const userId = '12000000-0000-4000-8000-000000000001';
const counterId = '32000000-0000-4000-8000-000000000001';
const row = { id: counterId, business_id: businessId, counter_name: 'Counter 1', model_key: 'custom', model_name: 'Other machine', settings: { ...defaultScaleSettings }, enabled: true, version: 1, verified_at: null };
beforeEach(() => { vi.clearAllMocks(); });

describe('secure scale profiles', () => {
  it('does not claim untested manufacturer protocols are certified', () => {
    expect(scaleModels.every(model => model.compatibility.includes('Configuration required'))).toBe(true);
    expect(scaleAdapters.every(adapter => !adapter.hardwareTested)).toBe(true);
  });
  it('validates supported settings and rejects secrets, commands, remote URLs and unsupported adapters', () => {
    expect(validateCounterSettings(defaultScaleSettings)).toEqual(defaultScaleSettings);
    for (const changes of [
      { pairingToken: 'secret' }, { command: 'RUN' }, { protocol: 'downloaded-script' },
      { bridgeUrl: 'http://192.168.1.5:17860' }, { bridgeUrl: 'https://untrusted.example' },
      { bridgeUrl: 'http://127.0.0.1:17860/redirect' }, { bridgeUrl: 'http://127.0.0.1:17860?token=secret' },
      { bridgeUrl: 'http://127.0.0.1:80' }, { transport: 'bluetooth-ble', serviceUuid: 'vendor-script' },
    ]) expect(() => validateCounterSettings({ ...defaultScaleSettings, ...changes })).toThrow();
  });
  it('rejects cross-tenant and malformed profiles even if returned by a server', () => {
    expect(parseScaleCounter(row, businessId).counterName).toBe('Counter 1');
    expect(() => parseScaleCounter(row, otherBusinessId)).toThrow('cross-business');
    expect(() => parseScaleCounter({ ...row, version: 0 }, businessId)).toThrow();
    expect(() => parseScaleCounter({ ...row, model_key: 'unknown' }, businessId)).toThrow();
    expect(() => parseScaleCounter({ ...row, verified_at: 'invalid' }, businessId)).toThrow();
  });
  it('keeps local counter selections separate for each account and business and stores only an ID', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) });
    saveCounterSelection(businessId, userId, counterId);
    expect(loadCounterSelection(businessId, userId)).toBe(counterId);
    expect(loadCounterSelection(otherBusinessId, userId)).toBe('');
    expect(loadCounterSelection(businessId, counterId)).toBe('');
    expect([...storage.values()]).toEqual([counterId]);
    vi.unstubAllGlobals();
  });
  it('sends only the versioned manager configuration to the RPC, with no client-supplied business ID', async () => {
    database.rpc.mockResolvedValue({ data: row, error: null });
    const details = { counterName: 'Counter 1', modelKey: 'custom', modelName: 'Other machine', settings: { ...defaultScaleSettings }, enabled: true };
    await scaleProfilesService.save(businessId, details);
    expect(database.rpc).toHaveBeenCalledWith('save_scale_counter', { p_details: details, p_id: undefined, p_version: undefined });
    await expect(scaleProfilesService.save(otherBusinessId, details, parseScaleCounter(row, businessId))).rejects.toThrow('different business');
  });
  it('treats a rejected server lease as unavailable instead of opening hardware', async () => {
    database.rpc.mockReturnValue({ abortSignal: vi.fn().mockResolvedValue({ data: false, error: null }) });
    await expect(scaleProfilesService.lease(parseScaleCounter(row, businessId), counterId)).rejects.toThrow('busy, disabled, changed');
  });
  it('aborts a stalled lease request within eight seconds and clears its timer', async () => {
    vi.useFakeTimers();
    database.rpc.mockReturnValue({ abortSignal: (signal: AbortSignal) => new Promise(resolve => { signal.addEventListener('abort', () => resolve({ data: null, error: new Error('Aborted') }), { once: true }); }) });
    try {
      const attempt = scaleProfilesService.lease(parseScaleCounter(row, businessId), counterId);
      const rejected = expect(attempt).rejects.toThrow('could not be verified');
      await vi.advanceTimersByTimeAsync(8000);
      await rejected;
      expect(vi.getTimerCount()).toBe(0);
    } finally { vi.useRealTimers(); }
  });
});
