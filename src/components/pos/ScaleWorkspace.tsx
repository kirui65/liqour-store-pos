import { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import type { User } from '../../types';
import { defaultScaleSettings, scaleConnection } from '../../lib/scaleConnection';
import { scaleCounterSession } from '../../lib/scaleCounterSession';
import { loadCounterSelection, saveCounterSelection, scaleModels, scaleProfilesService } from '../../lib/scaleProfiles';
import type { CounterDetails, ScaleCounter } from '../../lib/scaleProfiles';
import { useScale } from '../../lib/useScale';
import { ScalePanel } from './ScalePanel';

const emptyDetails = (): CounterDetails => ({ counterName: '', modelKey: 'custom', modelName: '', settings: { ...defaultScaleSettings }, enabled: true });
const checkLabels = { zeroChecked: 'Empty platform reads zero', tareChecked: 'Packaging tare and gross/net are correct', disconnectChecked: 'Unplug/reconnect and stale-reading checks passed', displayChecked: 'Live reading matches the physical display and is stable' };

export function ScaleWorkspace() {
  const { profile, user } = useAuth();
  if (!profile?.businessId || profile.id !== user?.id || profile.isPlatformOwner || !profile.active) return null;
  return <CounterWorkspace key={`${profile.businessId}:${profile.id}`} profile={profile} businessId={profile.businessId} />;
}

function CounterWorkspace({ profile, businessId }: { profile: User; businessId: string }) {
  const scale = useScale();
  const canManage = profile.role === 'admin' || profile.role === 'manager';
  const [counters, setCounters] = useState<ScaleCounter[]>([]);
  const [selectedId, setSelectedId] = useState(() => loadCounterSelection(businessId, profile.id));
  const [details, setDetails] = useState<CounterDetails>(emptyDetails);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pairingToken, setPairingToken] = useState('');
  const [reference, setReference] = useState('1');
  const [tolerance, setTolerance] = useState('0.005');
  const [checks, setChecks] = useState({ zeroChecked: false, tareChecked: false, disconnectChecked: false, displayChecked: false });
  const [audit, setAudit] = useState<{ action: string; version: number; created_at: string }[]>([]);
  const selected = counters.find(counter => counter.id === selectedId);
  const persisted = selected ? { counterName: selected.counterName, modelKey: selected.modelKey, modelName: selected.modelName, settings: selected.settings, enabled: selected.enabled } : null;
  const dirty = !persisted || JSON.stringify(details) !== JSON.stringify(persisted);
  const locked = busy || scale.connected || scale.status === 'connecting';
  const readingFresh = Boolean(scale.connected && scale.reading && ['stable','unconfirmed'].includes(scale.status) && scale.reading.kilograms > 0
    && Date.now() - scale.receivedAt <= details.settings.timeoutSeconds * 1000 && Date.now() >= scale.receivedAt
    && performance.now() - scale.receivedMonotonic <= details.settings.timeoutSeconds * 1000);

  useEffect(() => {
    let active = true;
    scaleCounterSession.setAccount(profile.id, businessId);
    void scaleProfilesService.list(businessId).then(rows => { if (active) { setCounters(rows); setLoaded(true); } }).catch(() => { if (active) setError('Cannot load authorised counters. Check network access and the scale-counter migration. Manual weight entry remains available.'); });
    return () => { active = false; void scaleCounterSession.stop(); };
  }, [businessId, profile.id]);

  useEffect(() => {
    setDetails(selected ? { counterName: selected.counterName, modelKey: selected.modelKey, modelName: selected.modelName, settings: { ...selected.settings }, enabled: selected.enabled } : emptyDetails());
    setChecks({ zeroChecked: false, tareChecked: false, disconnectChecked: false, displayChecked: false });
    setAudit([]); setPairingToken('');
  }, [selected]);

  const refresh = async () => {
    setBusy(true); setError('');
    await scaleCounterSession.stop();
    try { setCounters(await scaleProfilesService.list(businessId)); setLoaded(true); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not reload counters.'); } finally { setBusy(false); }
  };
  const remember = (counter: ScaleCounter) => {
    setCounters(rows => [...rows.filter(row => row.id !== counter.id), counter].sort((first, second) => first.counterName.localeCompare(second.counterName)));
    setSelectedId(counter.id); saveCounterSelection(businessId, profile.id, counter.id);
  };
  const save = async () => {
    if (!canManage || locked) return;
    setBusy(true); setError('');
    try { await scaleCounterSession.stop(); remember(await scaleProfilesService.save(businessId, details, selected)); } catch (failure) { setError(failure instanceof Error ? failure.message : 'Could not save counter.'); } finally { setBusy(false); }
  };
  const approve = async () => {
    if (!canManage || !selected || dirty || busy || !readingFresh || !scale.reading) return;
    scaleConnection.checkFreshness();
    const current = scaleConnection.getSnapshot();
    if (!current.connected || !current.reading || !['stable','unconfirmed'].includes(current.status) || current.validityId !== scale.validityId) {
      setError('The diagnostic reading changed or expired. Check the scale display again.'); return;
    }
    const measuredKg = current.reading.kilograms;
    setBusy(true); setError('');
    try {
      await scaleCounterSession.stop();
      remember(await scaleProfilesService.approve(selected, { ...checks, referenceKg: Number(reference), measuredKg, toleranceKg: Number(tolerance) }));
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'Installation check failed.'); } finally { setBusy(false); }
  };
  const connect = async (remembered: boolean) => {
    if (!selected || dirty || busy || !selected.enabled || (!selected.verifiedAt && !canManage)) throw new Error('Select and save an approved counter before connecting.');
    setBusy(true); setError('');
    try { await scaleCounterSession.start(selected, profile.id, remembered, pairingToken); } finally { setBusy(false); setPairingToken(''); }
  };

  return (
    <section aria-label="Counter scale profiles" className="mx-3 mb-3 max-h-[55vh] shrink-0 space-y-3 overflow-y-auto rounded-2xl border border-amber-200 bg-amber-50/60 p-3 sm:mx-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-sm font-bold text-gray-950">Business counter scales</h3><p className="text-xs text-gray-600">Each counter has its own configuration. Only business admins and managers can change it.</p></div><button type="button" onClick={() => void refresh()} disabled={locked} className="btn btn-secondary px-3 py-2 text-xs disabled:opacity-50">Reload counters</button></div>
      {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
      <div><label htmlFor="scale-counter" className="mb-1 block text-xs font-semibold text-gray-700">Counter assigned to this browser account</label><select id="scale-counter" className="select h-10 w-full text-sm" disabled={locked || !loaded} value={selectedId} onChange={event => { void scaleCounterSession.stop(); setSelectedId(event.target.value); if (event.target.value) saveCounterSelection(businessId, profile.id, event.target.value); }}><option value="">{canManage ? 'New counter / select a saved counter' : 'Select an approved counter'}</option>{counters.filter(counter => canManage || (counter.enabled && counter.verifiedAt)).map(counter => <option key={counter.id} value={counter.id}>{counter.counterName} — {counter.modelName}{!counter.enabled ? ' (disabled)' : !counter.verifiedAt ? ' (setup required)' : ''}</option>)}</select></div>
      {!loaded && <p role="status" className="text-xs text-gray-600">Waiting for authorised counter profiles. Scale capture stays disabled.</p>}
      {loaded && (canManage || selected) && <>
        <fieldset disabled={!canManage || locked} className="grid grid-cols-1 gap-3 sm:grid-cols-2 disabled:opacity-70">
          <div><label htmlFor="scale-counter-name" className="mb-1 block text-xs font-semibold text-gray-700">Counter name</label><input id="scale-counter-name" maxLength={80} value={details.counterName} onChange={event => setDetails({ ...details, counterName: event.target.value })} className="input h-10 text-sm" placeholder="e.g. Main counter 1" /></div>
          <div><label htmlFor="scale-model-profile" className="mb-1 block text-xs font-semibold text-gray-700">Manufacturer profile</label><select id="scale-model-profile" value={details.modelKey} onChange={event => setDetails({ ...details, modelKey: event.target.value })} className="select h-10 w-full text-sm">{scaleModels.map(model => <option key={model.key} value={model.key}>{model.label}</option>)}</select></div>
          <div><label htmlFor="scale-model-name" className="mb-1 block text-xs font-semibold text-gray-700">Manufacturer and exact model</label><input id="scale-model-name" maxLength={120} value={details.modelName} onChange={event => setDetails({ ...details, modelName: event.target.value })} className="input h-10 text-sm" placeholder="Read from the machine label" /></div>
          <label className="flex items-center gap-2 text-xs text-gray-700"><input type="checkbox" checked={details.enabled} onChange={event => setDetails({ ...details, enabled: event.target.checked })} />Counter enabled</label>
        </fieldset>
        <p className="text-xs text-amber-900">{scaleModels.find(model => model.key === details.modelKey)?.compatibility}. Binary or undocumented protocols are unsupported until a reviewed adapter is added. No downloaded scripts or device commands are accepted in profiles.</p>
        {selected && <div className="break-all text-xs text-gray-600"><p>Business ID: {businessId}</p><p>Counter ID: {selected.id} · Configuration revision {selected.version}</p><p>{selected.verifiedAt ? `Manager installation check recorded ${new Date(selected.verifiedAt).toLocaleString()}. This is not manufacturer certification.` : 'Installation checks required. Managers may connect for diagnostics, but scale sales are blocked.'}</p></div>}
        {details.settings.transport === 'ethernet' && <div><label htmlFor="scale-pairing-token" className="mb-1 block text-xs font-semibold text-gray-700">Local connector pairing token (this session only)</label><input id="scale-pairing-token" type="password" autoComplete="off" maxLength={128} spellCheck={false} value={pairingToken} disabled={locked} onChange={event => setPairingToken(event.target.value)} className="input h-10 text-sm" /><p className="mt-1 text-xs text-gray-600">Installer configures the connector with these business/counter IDs. The token is never saved in the cloud or browser storage.</p></div>}
        <ScalePanel settings={details.settings} onSettingsChange={settings => setDetails({ ...details, settings })} canEdit={canManage} onConnect={connect} onDisconnect={async () => { setPairingToken(''); await scaleCounterSession.stop(); }} busy={busy} canConnect={Boolean(selected?.enabled && !dirty && (canManage || selected.verifiedAt))} />
        {canManage && <div className="flex flex-wrap items-center gap-2"><button type="button" disabled={locked || !dirty} onClick={() => void save()} className="btn btn-primary px-3 py-2 text-xs disabled:opacity-50">Save counter configuration</button><p className="text-xs text-gray-600">Every save clears installation approval and is audited.</p></div>}
        {canManage && selected && <details className="rounded-xl border border-amber-200 bg-white p-3"><summary className="cursor-pointer text-sm font-semibold text-gray-800">Installation checks and diagnostics</summary><div className="mt-3 space-y-3">
          <p className="text-xs text-gray-600">Save, connect and check zero/tare. Unplug/reconnect and confirm stale readings are blocked. Then place a known reference weight and compare the live reading. Approval records the manager’s check, not a calibration certificate.</p>
          <p role="status" className="text-sm font-semibold">Live diagnostic weight: {scale.reading ? `${scale.reading.kilograms.toFixed(3)} kg (${scale.status}, ${scale.reading.net ? 'net' : 'gross'})` : 'No valid reading'}</p>
          <div className="grid grid-cols-2 gap-3"><div><label htmlFor="scale-reference-kg" className="mb-1 block text-xs font-semibold">Reference weight (kg)</label><input id="scale-reference-kg" type="number" min="0.001" max="1000000" step="any" className="input" value={reference} disabled={busy} onChange={event => setReference(event.target.value)} /></div><div><label htmlFor="scale-tolerance-kg" className="mb-1 block text-xs font-semibold">Allowed difference (kg)</label><input id="scale-tolerance-kg" type="number" min="0" max="0.1" step="any" className="input" value={tolerance} disabled={busy} onChange={event => setTolerance(event.target.value)} /></div></div>
          <p className="text-xs text-gray-600">Use the documented tolerance; the application also limits it to 1% of the reference and 0.1 kg. This does not establish legal-for-trade compliance.</p>
          {Object.entries(checkLabels).map(([key, label]) => <label key={key} className="flex items-start gap-2 text-xs text-gray-700"><input type="checkbox" checked={checks[key as keyof typeof checks]} disabled={busy} onChange={event => setChecks({ ...checks, [key]: event.target.checked })} />{label}</label>)}
          <button type="button" disabled={busy || dirty || !readingFresh || !Object.values(checks).every(Boolean) || !reference.trim() || !tolerance.trim()} onClick={() => void approve()} className="btn btn-primary px-3 py-2 text-xs disabled:opacity-50">Record installation check</button>
          <button type="button" disabled={busy} onClick={() => { void scaleProfilesService.audit(businessId, selected.id).then(setAudit).catch(() => setError('Could not load audit history.')); }} className="btn btn-secondary ml-2 px-3 py-2 text-xs">View audit history</button>
          <ul className="space-y-1 text-xs text-gray-600">{audit.map(entry => <li key={`${entry.created_at}:${entry.version}`}>{new Date(entry.created_at).toLocaleString()} · {entry.action} · revision {entry.version}</li>)}</ul>
        </div></details>}
      </>}
    </section>
  );
}
