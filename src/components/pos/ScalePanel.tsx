import { useState } from 'react';
import { Scale, Settings2 } from 'lucide-react';
import type { ScaleSettings, ScaleStatus } from '../../lib/scaleConnection';
import { scaleAdapters } from '../../lib/scaleProfiles';
import { useScale } from '../../lib/useScale';

const statusLabels: Record<ScaleStatus, string> = { disconnected: 'Disconnected', connecting: 'Connecting…', waiting: 'Connected · waiting for weight', stable: 'Stable weight', unstable: 'Weight moving', unconfirmed: 'Confirm stability', overload: 'Overload / underload', invalid: 'Output format not recognised', stale: 'No fresh reading', error: 'Connection failed' };

interface ScalePanelProps {
  settings: ScaleSettings; onSettingsChange: (settings: ScaleSettings) => void; canEdit: boolean;
  onConnect: (remembered: boolean) => Promise<void>; onDisconnect: () => Promise<void>; busy: boolean; canConnect: boolean;
}

export function ScalePanel({ settings, onSettingsChange, canEdit, onConnect, onDisconnect, busy: pending, canConnect }: ScalePanelProps) {
  const snapshot = useScale();
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState('');
  const busy = pending || snapshot.status === 'connecting';
  const update = <Key extends keyof ScaleSettings>(key: Key, value: ScaleSettings[Key]) => onSettingsChange({ ...settings, [key]: value });
  const connect = async (remembered = false) => {
    setError('');
    try { await onConnect(remembered); setExpanded(false); } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not connect the scale.');
      setExpanded(true);
    }
  };

  return (
    <section className="mx-3 mb-3 shrink-0 rounded-2xl border border-amber-200 bg-amber-50/60 p-3 sm:mx-4" aria-label="Weighing scale connection">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2"><Scale className="h-5 w-5 shrink-0 text-amber-800" /><div><p className="text-sm font-bold text-gray-950">Counter weighing scale</p><p role="status" className="text-xs font-medium text-amber-900">{statusLabels[snapshot.status]}{snapshot.reading ? ` · ${snapshot.reading.kilograms.toFixed(3)} kg ${snapshot.reading.net ? 'net' : 'gross'}` : ''}</p></div></div>
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setExpanded(value => !value)} aria-expanded={expanded} aria-label="Scale connection settings" disabled={busy} className="rounded-lg p-2 text-amber-900 hover:bg-amber-100"><Settings2 className="h-4 w-4" /></button>
          {snapshot.connected || busy ? <button type="button" onClick={() => void onDisconnect()} className="btn btn-secondary px-3 py-2 text-xs">Disconnect</button> : <button type="button" disabled={!canConnect} onClick={() => { if (!expanded) setExpanded(true); else void connect(); }} className="btn btn-primary px-3 py-2 text-xs disabled:opacity-50">Connect scale</button>}
        </div>
      </div>
      {(error || snapshot.message) && <p role="alert" className="mt-2 text-xs text-rose-800">{error || snapshot.message}</p>}
      {expanded && <div className="mt-3 max-h-80 space-y-3 overflow-y-auto border-t border-amber-200 pt-3">
        <fieldset disabled={!canEdit || snapshot.connected || busy} className="grid grid-cols-1 gap-3 sm:grid-cols-2 disabled:opacity-60">
          <div><label htmlFor="scale-transport" className="mb-1 block text-xs font-semibold text-gray-700">Connection</label><select id="scale-transport" value={settings.transport} onChange={event => update('transport', event.target.value as ScaleSettings['transport'])} className="select h-10 w-full text-sm"><option value="serial">RS-232 / USB serial adapter</option><option value="bluetooth-serial">Bluetooth Classic (paired serial)</option><option value="bluetooth-ble">Bluetooth Low Energy (BLE)</option><option value="ethernet">Ethernet via local connector</option></select></div>
          <div><label htmlFor="scale-format" className="mb-1 block text-xs font-semibold text-gray-700">Weight output format</label><select id="scale-format" value={settings.protocol} onChange={event => update('protocol', event.target.value as ScaleSettings['protocol'])} className="select h-10 w-full text-sm">{scaleAdapters.map(adapter => <option key={adapter.key} value={adapter.key}>{adapter.label}</option>)}</select></div>
          {['serial', 'bluetooth-serial'].includes(settings.transport) && <>
            <div><label htmlFor="scale-baud" className="mb-1 block text-xs font-semibold text-gray-700">Baud rate</label><select id="scale-baud" value={settings.baudRate} onChange={event => update('baudRate', Number(event.target.value))} className="select h-10 w-full text-sm">{[1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200].map(rate => <option key={rate} value={rate}>{rate}</option>)}</select></div>
            <div className="grid grid-cols-3 gap-2"><div><label htmlFor="scale-bits" className="mb-1 block text-xs font-semibold text-gray-700">Data bits</label><select id="scale-bits" value={settings.dataBits} onChange={event => update('dataBits', Number(event.target.value) as 7 | 8)} className="select h-10 w-full text-sm"><option value={8}>8</option><option value={7}>7</option></select></div><div><label htmlFor="scale-parity" className="mb-1 block text-xs font-semibold text-gray-700">Parity</label><select id="scale-parity" value={settings.parity} onChange={event => update('parity', event.target.value as ScaleSettings['parity'])} className="select h-10 w-full text-sm"><option value="none">None</option><option value="even">Even</option><option value="odd">Odd</option></select></div><div><label htmlFor="scale-stop" className="mb-1 block text-xs font-semibold text-gray-700">Stop bits</label><select id="scale-stop" value={settings.stopBits} onChange={event => update('stopBits', Number(event.target.value) as 1 | 2)} className="select h-10 w-full text-sm"><option value={1}>1</option><option value={2}>2</option></select></div></div>
          </>}
          {settings.transport === 'bluetooth-ble' && <><div><label htmlFor="scale-service" className="mb-1 block text-xs font-semibold text-gray-700">Manufacturer service UUID</label><input id="scale-service" value={settings.serviceUuid} onChange={event => update('serviceUuid', event.target.value)} className="input h-10 text-sm" /></div><div><label htmlFor="scale-characteristic" className="mb-1 block text-xs font-semibold text-gray-700">Weight characteristic UUID</label><input id="scale-characteristic" value={settings.characteristicUuid} onChange={event => update('characteristicUuid', event.target.value)} className="input h-10 text-sm" /></div></>}
          {settings.transport === 'bluetooth-ble' && <div><label htmlFor="scale-ble-framing" className="mb-1 block text-xs font-semibold text-gray-700">Bluetooth record framing</label><select id="scale-ble-framing" value={settings.bleFraming} onChange={event => update('bleFraming', event.target.value as ScaleSettings['bleFraming'])} className="select h-10 w-full text-sm"><option value="delimited">CR / LF / ETX terminated (safe default)</option><option value="notification">One complete record per notification (vendor confirmed)</option></select></div>}
          {settings.transport === 'ethernet' && <div><label htmlFor="scale-bridge" className="mb-1 block text-xs font-semibold text-gray-700">Local connector address</label><input id="scale-bridge" type="url" value={settings.bridgeUrl} onChange={event => update('bridgeUrl', event.target.value)} className="input h-10 text-sm" /></div>}
          <div><label htmlFor="scale-unit" className="mb-1 block text-xs font-semibold text-gray-700">Unit when output omits it</label><select id="scale-unit" value={settings.unit} onChange={event => update('unit', event.target.value as ScaleSettings['unit'])} className="select h-10 w-full text-sm"><option value="kg">Kilograms (kg)</option><option value="g">Grams (g)</option><option value="lb">Pounds (lb)</option><option value="oz">Ounces (oz)</option></select></div>
          <div><label htmlFor="scale-timeout" className="mb-1 block text-xs font-semibold text-gray-700">Reading timeout (seconds)</label><input id="scale-timeout" type="number" min={2} max={60} value={settings.timeoutSeconds} onChange={event => update('timeoutSeconds', Number(event.target.value))} className="input h-10 text-sm" /></div>
          <label className="flex items-start gap-2 text-xs text-gray-700 sm:col-span-2"><input type="checkbox" checked={settings.net} onChange={event => update('net', event.target.checked)} className="mt-0.5" />Output is already net weight when no gross/net marker is supplied. Packaging will not be deducted again.</label>
        </fieldset>
        <p className="text-xs leading-5 text-gray-600">{settings.transport === 'ethernet' ? 'Start the Jay POS scale connector on this computer with the scale’s IP address and TCP port. Allow local-network access if the browser asks.' : settings.transport === 'bluetooth-serial' ? 'Pair the scale in your computer’s Bluetooth settings first, then select its serial port. Match the scale’s communication settings.' : settings.transport === 'bluetooth-ble' ? 'Enter the vendor’s UUIDs for text weight notifications. Binary Bluetooth protocols need a matching device adapter.' : 'Connect the RS-232 cable or USB serial adapter, then choose the scale port. Match the settings in the scale’s communication menu.'}</p>
        {!snapshot.connected && <div className="flex flex-wrap gap-2"><button type="button" disabled={busy || !canConnect} onClick={() => void connect()} className="btn btn-primary px-3 py-2 text-sm disabled:opacity-50">{busy ? 'Connecting…' : 'Choose device and connect'}</button>{['serial', 'bluetooth-serial'].includes(settings.transport) && <button type="button" disabled={busy || !canConnect} onClick={() => void connect(true)} className="btn btn-secondary px-3 py-2 text-sm disabled:opacity-50">Reconnect permitted device</button>}</div>}
      </div>}
    </section>
  );
}
