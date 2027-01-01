import { supabase } from './supabase';
import { defaultScaleSettings, validateScaleSettings } from './scaleConnection';
import type { ScaleSettings } from './scaleConnection';
import type { Json } from './database.types';
import { scaleProtocolAdapters } from './scaleProtocol';

export const scaleModels = [
  { key: 'custom', label: 'Other manufacturer / custom model', compatibility: 'Configuration required — supported text protocols only' },
  { key: 'adler-tma30', label: 'ADLER TMA-30 series', compatibility: 'Configuration required — not physically tested by Jay POS' },
] as const;
export const scaleAdapters = Object.values(scaleProtocolAdapters);
export interface ScaleCounter {
  id: string; businessId: string; counterName: string; modelKey: string; modelName: string;
  settings: ScaleSettings; enabled: boolean; version: number; verifiedAt: string | null;
}
export interface CounterDetails { counterName: string; modelKey: string; modelName: string; settings: ScaleSettings; enabled: boolean }
export interface InstallationCheck {
  zeroChecked: boolean; tareChecked: boolean; disconnectChecked: boolean; displayChecked: boolean;
  referenceKg: number; measuredKg: number; toleranceKg: number;
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validateCounterSettings(value: unknown): ScaleSettings {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid scale settings.');
  const entries = value as Record<string, unknown>;
  if (Object.keys(entries).length !== Object.keys(defaultScaleSettings).length || Object.keys(entries).some(key => !(key in defaultScaleSettings))) throw new Error('Unknown scale setting. Credentials and commands must not be stored in a profile.');
  const settings = value as ScaleSettings;
  validateScaleSettings(settings);
  const bridge = new URL(settings.bridgeUrl);
  if (settings.bridgeUrl !== `http://127.0.0.1:${bridge.port}` || Number(bridge.port) < 1024 || Number(bridge.port) > 65535) throw new Error('Use a loopback connector address such as http://127.0.0.1:17860.');
  if (settings.serviceUuid.length > 128 || settings.characteristicUuid.length > 128) throw new Error('Invalid Bluetooth identifiers.');
  const bluetoothUuid = /^([0-9a-f]{4}|[0-9a-f]{8}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
  if (settings.transport === 'bluetooth-ble' && (!bluetoothUuid.test(settings.serviceUuid) || !bluetoothUuid.test(settings.characteristicUuid))) throw new Error('Enter the manufacturer’s numeric Bluetooth service and characteristic UUIDs.');
  return { ...settings };
}
export function parseScaleCounter(value: unknown, businessId: string): ScaleCounter {
  const row = value as Record<string, unknown> | null;
  if (!row || !uuid.test(String(row.id)) || row.business_id !== businessId || typeof row.counter_name !== 'string'
    || typeof row.model_name !== 'string' || !scaleModels.some(model => model.key === row.model_key)
    || typeof row.enabled !== 'boolean' || !Number.isSafeInteger(row.version) || Number(row.version) < 1
    || (row.verified_at !== null && (typeof row.verified_at !== 'string' || !Number.isFinite(Date.parse(row.verified_at))))) throw new Error('Invalid or cross-business scale profile.');
  return { id: String(row.id), businessId, counterName: row.counter_name, modelKey: String(row.model_key), modelName: row.model_name, settings: validateCounterSettings(row.settings), enabled: row.enabled, version: Number(row.version), verifiedAt: row.verified_at as string | null };
}
function selectionKey(businessId: string, userId: string) {
  if (!uuid.test(businessId) || !uuid.test(userId)) throw new Error('An active business account is required.');
  return `jay-pos:scale-counter:${businessId}:${userId}`;
}
export function loadCounterSelection(businessId: string, userId: string): string {
  try { const selected = localStorage.getItem(selectionKey(businessId, userId)); return selected && uuid.test(selected) ? selected : ''; } catch { return ''; }
}
export function saveCounterSelection(businessId: string, userId: string, counterId: string) {
  if (!uuid.test(counterId)) return;
  try { localStorage.setItem(selectionKey(businessId, userId), counterId); } catch { return; }
}
export const scaleProfilesService = {
  async list(businessId: string) {
    if (!uuid.test(businessId)) throw new Error('An active business account is required.');
    const { data, error } = await supabase.from('scale_counters').select('*').eq('business_id', businessId).order('counter_name').limit(100);
    if (error) throw new Error('Could not load scale counters. Check access, network and the scale-counter database migration.');
    return (data || []).map(row => parseScaleCounter(row, businessId));
  },
  async save(businessId: string, details: CounterDetails, current?: ScaleCounter) {
    validateCounterSettings(details.settings);
    if (!details.counterName.trim() || details.counterName.trim().length > 80 || !details.modelName.trim() || details.modelName.trim().length > 120 || !scaleModels.some(model => model.key === details.modelKey)) throw new Error('Enter a counter name, manufacturer/model and supported profile.');
    if (current && current.businessId !== businessId) throw new Error('Counter belongs to a different business.');
    const { data, error } = await supabase.rpc('save_scale_counter', { p_details: details as unknown as Json, p_id: current?.id ?? undefined, p_version: current?.version ?? undefined });
    if (error) throw new Error(error.message);
    return parseScaleCounter(data, businessId);
  },
  async approve(counter: ScaleCounter, check: InstallationCheck) {
    const { data, error } = await supabase.rpc('check_scale_installation', { p_id: counter.id, p_version: counter.version, p_check: check as unknown as Json });
    if (error) throw new Error(error.message);
    return parseScaleCounter(data, counter.businessId);
  },
  async lease(counter: ScaleCounter, token: string, release = false) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const { data, error } = await supabase.rpc('lease_scale_counter', { p_id: counter.id, p_version: counter.version, p_token: token, p_release: release }).abortSignal(controller.signal);
      if (error) throw new Error('Counter access could not be verified. Reconnect after checking your account and network.');
      if (data !== true && !release) throw new Error('Counter is busy, disabled, changed, or awaiting installation checks. Reload and try again.');
    } finally { clearTimeout(timer); }
  },
  async audit(businessId: string, counterId: string) {
    const { data, error } = await supabase.from('scale_counter_audit').select('action, version, created_at').eq('business_id', businessId).eq('counter_id', counterId).order('created_at', { ascending: false }).limit(10);
    if (error) throw new Error('Could not load counter audit history.');
    return data || [];
  },
};
